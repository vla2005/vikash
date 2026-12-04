package com.vikash_api.integrations.applepay;

import com.vikash_api.dtos.requests.AiAnalysisContext;
import com.vikash_api.dtos.requests.ReviewedTransactionRequest;
import com.vikash_api.dtos.responses.AiAnalysisResponse;
import com.vikash_api.entities.UserEntity;
import com.vikash_api.enums.PaymentMethod;
import com.vikash_api.enums.TransactionType;
import com.vikash_api.exceptions.AiAnalysisUnavailableException;
import com.vikash_api.exceptions.InvalidTokenException;
import com.vikash_api.exceptions.InvalidTransactionException;
import com.vikash_api.exceptions.RequestLimitException;
import com.vikash_api.repositories.AccountRepository;
import com.vikash_api.repositories.CreditCardRepository;
import com.vikash_api.repositories.RefreshTokenRepository;
import com.vikash_api.repositories.UserRepository;
import com.vikash_api.repositories.VoiceEntryReceiptRepository;
import com.vikash_api.services.AiAnalysisService;
import com.vikash_api.services.AiUsageService;
import com.vikash_api.services.AuthenticatedUserService;
import com.vikash_api.services.CategoryService;
import com.vikash_api.services.JwtService;
import com.vikash_api.services.ReviewedTransactionService;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import lombok.RequiredArgsConstructor;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import tools.jackson.databind.ObjectMapper;

import static com.vikash_api.integrations.applepay.ApplePayController.*;

@Service
@RequiredArgsConstructor
class ApplePayService {
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Pattern CREDENTIAL = Pattern.compile("ApplePay ([A-Za-z0-9_-]{43})");
    private final ApplePayEnrollmentRepository enrollments;
    private final AuthenticatedUserService auth;
    private final JwtService jwt;
    private final UserRepository users;
    private final RefreshTokenRepository sessions;
    private final AccountRepository accounts;
    private final CreditCardRepository cards;
    private final ReviewedTransactionService reviewed;
    private final VoiceEntryReceiptRepository receipts;
    private final CategoryService categories;
    private final AiAnalysisService ai;
    private final AiUsageService aiUsage;
    private final PlatformTransactionManager transactionManager;
    private final ObjectMapper json;

    @Transactional(readOnly = true)
    public Settings settings(String authorization) {
        return enrollments.findById(familyId(authorization))
                .map(entry -> new Settings(true, entry.getDestinationUuid(), entry.getKind(), entry.getActivationId()))
                .orElseGet(() -> new Settings(false, null, null, null));
    }

    @Transactional
    public Activation enable(String authorization, Destination destination) {
        var user = lockUser(auth.getCurrentUser().getUuid());
        var family = familyId(authorization);
        validateDestination(user, destination.kind(), destination.destinationUuid());
        var bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        String credential = Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
        var entry = enrollments.findById(family).orElseGet(ApplePayEnrollment::new);
        entry.setFamilyId(family);
        entry.setUser(user);
        entry.setCredentialHash(jwt.hashToken(credential));
        entry.setActivationId(UUID.randomUUID());
        entry.setDestinationUuid(destination.destinationUuid());
        entry.setKind(destination.kind());
        enrollments.save(entry);
        return new Activation(entry.getActivationId(), credential);
    }

    @Transactional
    public void disable(String authorization) {
        lockUser(auth.getCurrentUser().getUuid());
        enrollments.deleteById(familyId(authorization));
    }

    public void importPurchase(String authorization, Purchase purchase) {
        var matcher = CREDENTIAL.matcher(authorization == null ? "" : authorization);
        if (!matcher.matches()) { throw inactive(); }
        String hash = jwt.hashToken(matcher.group(1));
        String walletId = purchase.walletTransactionId();
        String event = walletId == null ? "request:" + purchase.requestId() : "wallet:" + walletId;
        var receiptId = UUID.nameUUIDFromBytes(("apple-pay:" + event).getBytes(StandardCharsets.UTF_8));
        var fingerprint = jwt.hashToken(json.writeValueAsString(List.of(purchase.merchant().strip(),
                purchase.amount().setScale(2), purchase.currency(), walletId == null ? purchase.occurredAt() : "")));
        var transaction = new TransactionTemplate(transactionManager);
        ImportContext input = transaction.execute(status -> {
            var user = activeEnrollment(hash).getUser();
            var existing = receipts.findByUserIdAndRequestId(user.getId(), receiptId);
            if (existing.isPresent()) {
                if (!existing.get().getPayloadHash().equals(fingerprint)) {
                    throw new InvalidTransactionException("Este registro do Apple Pay já foi usado com outros dados.");
                }
                return null;
            }
            var catalog = asUser(user, categories::get);
            return new ImportContext(user.getId(), new AiAnalysisContext(List.of(), List.of(),
                    catalog.defaultCategories(), catalog.customCategories()));
        });
        if (input == null) { return; }

        var suggestion = classify(purchase, input);
        transaction.executeWithoutResult(status -> {
            // Disabling the integration while Gemini is responding must prevent the write.
            var user = lockUser(enrollments.findOwnerUuid(hash).orElseThrow(ApplePayService::inactive));
            var entry = activeEnrollment(hash);
            var destination = entry.getDestinationUuid();
            var kind = entry.getKind();
            validateDestination(user, kind, destination);
            asUser(user, () -> {
                var current = categories.get();
                var custom = suggestion == null ? null : current.customCategories().stream()
                        .map(item -> item.uuid()).filter(id -> id.equals(suggestion.customCategoryUuid()))
                        .findFirst().orElse(null);
                var standard = suggestion == null || custom != null ? null : current.defaultCategories().stream()
                        .map(item -> item.name()).filter(name -> name.equals(suggestion.defaultCategoryName()))
                        .findFirst().orElse(null);
                boolean credit = kind == PaymentMethod.CREDIT_CARD;
                var expense = new AiAnalysisResponse(purchase.merchant().strip(), purchase.amount().setScale(2),
                        TransactionType.EXPENSE, kind, purchase.occurredAt(), credit ? null : destination,
                        credit ? destination : null, null, standard, custom, 1, List.of());
                reviewed.confirmImported(new ReviewedTransactionRequest(receiptId,
                        "Compra registrada automaticamente pelo Apple Pay.", expense), fingerprint);
                return null;
            });
        });
    }

    private AiAnalysisResponse classify(Purchase purchase, ImportContext input) {
        var payment = json.writeValueAsString(Map.of("origem", "Apple Pay", "estabelecimento", purchase.merchant(),
                "valor", purchase.amount(), "moeda", purchase.currency(), "data", purchase.occurredAt()));
        try (var permit = aiUsage.acquire(input.userId())) {
            return ai.analyzeApplePay(payment, input.catalog());
        } catch (AiAnalysisUnavailableException | InvalidTransactionException | RequestLimitException unavailable) {
            // The payment is already validated. If categorization fails, keep the expense uncategorized.
            return null;
        }
    }

    private record ImportContext(Long userId, AiAnalysisContext catalog) {}

    private ApplePayEnrollment activeEnrollment(String hash) {
        var entry = enrollments.findByCredentialHash(hash).orElseThrow(ApplePayService::inactive);
        var user = entry.getUser();
        if (!user.isEnabled() || !sessions.existsByFamilyIdAndUser_UuidAndRevokedFalseAndExpiresAtAfter(
                entry.getFamilyId(), user.getUuid(), Instant.now())) { throw inactive(); }
        return entry;
    }

    private <T> T asUser(UserEntity user, Supplier<T> action) {
        var previous = SecurityContextHolder.getContext();
        var scoped = SecurityContextHolder.createEmptyContext();
        scoped.setAuthentication(UsernamePasswordAuthenticationToken.authenticated(user, null, List.of()));
        SecurityContextHolder.setContext(scoped);
        try {
            return action.get();
        } finally {
            SecurityContextHolder.setContext(previous);
        }
    }

    private String familyId(String authorization) {
        if (!authorization.startsWith("Bearer ")) { throw inactive(); }
        return jwt.extractAccessTokenClaims(authorization.substring(7)).get("familyId", String.class);
    }

    private UserEntity lockUser(UUID uuid) {
        return users.findByUuidForUpdate(uuid).filter(UserEntity::isEnabled).orElseThrow(ApplePayService::inactive);
    }

    private void validateDestination(UserEntity user, PaymentMethod kind, UUID destinationUuid) {
        boolean available = switch (kind) {
            case CREDIT_CARD -> cards.findOwnedForUpdate(destinationUuid, user.getId())
                    .filter(card -> Boolean.TRUE.equals(card.getActive())).isPresent();
            case DEBIT_CARD -> accounts.findOwnedForUpdate(destinationUuid, user.getId())
                    .filter(account -> Boolean.TRUE.equals(account.getActive())).isPresent();
            default -> false;
        };
        if (!available) { throw new InvalidTransactionException("Escolha uma conta ou cartão ativo no ViKash."); }
    }

    private static InvalidTokenException inactive() {
        return new InvalidTokenException("Ative o Apple Pay no ViKash para registrar compras.");
    }
}
