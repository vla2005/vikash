package com.vikash_api.integrations.applepay;

import com.vikash_api.dtos.requests.AiAnalysisContext;
import com.vikash_api.dtos.requests.ReviewedTransactionRequest;
import com.vikash_api.dtos.responses.AiAnalysisResponse;
import com.vikash_api.entities.CustomCategoryEntity;
import com.vikash_api.entities.DefaultCategoriesEntity;
import com.vikash_api.entities.UserEntity;
import com.vikash_api.entities.VoiceEntryReceiptEntity;
import com.vikash_api.enums.PaymentMethod;
import com.vikash_api.enums.TransactionType;
import com.vikash_api.exceptions.AiAnalysisUnavailableException;
import com.vikash_api.exceptions.InvalidTokenException;
import com.vikash_api.exceptions.InvalidTransactionException;
import com.vikash_api.exceptions.RequestLimitException;
import com.vikash_api.exceptions.TransactionNotFoundException;
import com.vikash_api.repositories.AccountRepository;
import com.vikash_api.repositories.CreditCardPurchaseRepository;
import com.vikash_api.repositories.CreditCardRepository;
import com.vikash_api.repositories.CustomCategoryRepository;
import com.vikash_api.repositories.DefaultCategoryRepository;
import com.vikash_api.repositories.RefreshTokenRepository;
import com.vikash_api.repositories.TransactionRepository;
import com.vikash_api.repositories.UserRepository;
import com.vikash_api.repositories.VoiceEntryReceiptRepository;
import com.vikash_api.services.AiAnalysisService;
import com.vikash_api.services.AiUsageService;
import com.vikash_api.services.AuthenticatedUserService;
import com.vikash_api.services.CategoryService;
import com.vikash_api.services.JwtService;
import com.vikash_api.services.ReviewedTransactionService;
import jakarta.persistence.EntityManager;
import java.math.BigDecimal;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.Base64;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.function.Supplier;
import java.util.function.BiConsumer;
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
    private final TransactionRepository transactions;
    private final CreditCardPurchaseRepository purchases;
    private final ReviewedTransactionService reviewed;
    private final VoiceEntryReceiptRepository receipts;
    private final CategoryService categories;
    private final DefaultCategoryRepository defaults;
    private final CustomCategoryRepository customCategories;
    private final AiAnalysisService ai;
    private final AiUsageService aiUsage;
    private final PlatformTransactionManager transactionManager;
    private final ObjectMapper json;
    private final EntityManager entityManager;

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

    public ImportResult importPurchase(String authorization, Purchase purchase) {
        var matcher = CREDENTIAL.matcher(authorization == null ? "" : authorization);
        if (!matcher.matches()) { throw inactive(); }
        String hash = jwt.hashToken(matcher.group(1));
        String walletId = purchase.walletTransactionId();
        String event = walletId == null ? "request:" + purchase.requestId() : "wallet:" + walletId;
        var receiptId = UUID.nameUUIDFromBytes(("apple-pay:" + event).getBytes(StandardCharsets.UTF_8));
        var fingerprint = jwt.hashToken(json.writeValueAsString(List.of(purchase.merchant().strip(),
                purchase.amount().setScale(2), purchase.currency(), walletId == null ? purchase.occurredAt() : "")));
        var data = new PurchaseData(purchase.merchant().strip(), purchase.amount().setScale(2), purchase.occurredAt());
        var transaction = new TransactionTemplate(transactionManager);
        ImportContext input = transaction.execute(status -> {
            var user = lockUser(enrollments.findOwnerUuid(hash).orElseThrow(ApplePayService::inactive));
            var entry = activeEnrollment(hash);
            var existing = receipts.findByUserIdAndRequestId(user.getId(), receiptId);
            if (existing.isPresent()) {
                if (!existing.get().getPayloadHash().equals(fingerprint)) {
                    throw new InvalidTransactionException("Este registro do Apple Pay já foi usado com outros dados.");
                }
                return new ImportContext(user.getId(), null, importResult(existing.get()));
            }
            var destination = entry.getDestinationUuid();
            var kind = entry.getKind();
            validateDestination(user, kind, destination);
            return asUser(user, () -> {
                boolean credit = kind == PaymentMethod.CREDIT_CARD;
                var expense = new AiAnalysisResponse(data.merchant(), data.amount(),
                        TransactionType.EXPENSE, kind, data.occurredAt(), credit ? null : destination,
                        credit ? destination : null, null, null, null, 1, List.of());
                var receipt = reviewed.confirmImported(new ReviewedTransactionRequest(receiptId,
                        "Compra registrada automaticamente pelo Apple Pay.", expense), fingerprint, true);
                return new ImportContext(user.getId(), catalog(), importResult(receipt));
            });
        });
        if (input.catalog() == null) { return input.result(); }

        var suggestion = classify(data, "", input.userId(), input.catalog());
        return transaction.execute(status -> {
            // The expense and its receipt were committed before contacting Gemini.
            entityManager.clear();
            var receipt = receipts.findByUserIdAndRequestId(input.userId(), receiptId).orElseThrow();
            var category = resolveCategory(suggestion, input.userId());
            try {
                var pending = pendingReview(receipt.getFinancialUuid(), input.userId());
                if (pending.data().equals(data) && (category.standard() != null || category.custom() != null)) {
                    pending.apply().accept(category, data.merchant());
                    receipt.setApplePayPendingMerchant(null);
                }
            } catch (TransactionNotFoundException alreadyHandled) {
                receipt.setApplePayPendingMerchant(null);
            }
            receipt.setApplePayAnalyzing(false);
            return importResult(receipt);
        });
    }

    public void describe(UUID uuid, String description) {
        var user = auth.getCurrentUser();
        var transaction = new TransactionTemplate(transactionManager);
        var original = transaction.execute(status -> pendingReview(uuid, user.getId()).data());
        var suggestion = classify(original, description, user.getId(), catalog());
        transaction.executeWithoutResult(status -> {
            // The request's persistence context may have cached the copy read before Gemini ran.
            entityManager.clear();
            lockUser(user.getUuid());
            var category = resolveCategory(suggestion, user.getId());
            var review = pendingReview(uuid, user.getId());
            if (!review.data().equals(original)) {
                throw new InvalidTransactionException("A compra mudou. Atualize os detalhes e tente novamente.");
            }
            review.apply().accept(category, description);
            review.receipt().setApplePayPendingMerchant(null);
            review.receipt().setApplePayAnalyzing(false);
        });
    }

    @Transactional
    public ImportResult review(UUID uuid) {
        var pending = pendingReview(uuid, auth.getCurrentUserId());
        return new ImportResult(uuid, pending.credit(), true);
    }

    private ReviewTarget pendingReview(UUID uuid, Long userId) {
        var receipt = receipts.findByUserIdAndFinancialUuid(userId, uuid)
                .filter(entry -> entry.getApplePayPendingMerchant() != null)
                .orElseThrow(ApplePayService::reviewNotFound);
        String merchant = receipt.getApplePayPendingMerchant();
        // The standard editor can change payment method and keep the same financial UUID.
        var credit = purchases.findOwnedForUpdate(uuid, userId)
                .filter(entry -> merchant.equals(entry.getDescription()) && entry.getDefaultCategory() == null
                        && entry.getCustomCategory() == null);
        if (credit.isPresent()) {
            var purchase = credit.get();
            return new ReviewTarget(receipt, true, new PurchaseData(merchant, purchase.getAmount(), purchase.getOccurredAt()),
                    (category, description) -> {
                        purchase.setDescription(description);
                        purchase.setDefaultCategory(category.standard());
                        purchase.setCustomCategory(category.custom());
                    });
        }
        var expense = transactions.findOwnedForUpdate(uuid, userId)
                .filter(entry -> merchant.equals(entry.getDescription()) && entry.getDefaultCategory() == null
                        && entry.getCustomCategory() == null).orElseThrow(ApplePayService::reviewNotFound);
        return new ReviewTarget(receipt, false, new PurchaseData(merchant, expense.getAmount(), expense.getOccurredAt()),
                (category, description) -> {
                    expense.setDescription(description);
                    expense.setDefaultCategory(category.standard());
                    expense.setCustomCategory(category.custom());
                });
    }

    private static TransactionNotFoundException reviewNotFound() {
        return new TransactionNotFoundException("Esta compra já foi revisada ou não está mais disponível.");
    }

    private AiAnalysisContext catalog() {
        var catalog = categories.get();
        return new AiAnalysisContext(List.of(), List.of(), catalog.defaultCategories(), catalog.customCategories());
    }

    private Category resolveCategory(AiAnalysisResponse suggestion, Long userId) {
        if (suggestion == null) { return new Category(null, null); }
        var custom = suggestion.customCategoryUuid() == null ? null
                : customCategories.findOwnedForUpdate(suggestion.customCategoryUuid(), userId).orElse(null);
        var standard = custom != null || suggestion.defaultCategoryName() == null ? null
                : defaults.findByName(suggestion.defaultCategoryName()).orElse(null);
        return new Category(standard, custom);
    }

    private AiAnalysisResponse classify(PurchaseData data, String description, Long userId, AiAnalysisContext catalog) {
        var payment = json.writeValueAsString(Map.of("origem", "Apple Pay", "estabelecimento", data.merchant(),
                "valor", data.amount(), "moeda", "BRL", "data", data.occurredAt(), "descricaoDoUsuario", description));
        try (var permit = aiUsage.acquire(userId)) {
            return ai.analyzeApplePay(payment, catalog);
        } catch (AiAnalysisUnavailableException | InvalidTransactionException | RequestLimitException unavailable) {
            // The payment is already validated. If categorization fails, keep the expense uncategorized.
            return null;
        }
    }

    private static ImportResult importResult(VoiceEntryReceiptEntity receipt) {
        return new ImportResult(receipt.getFinancialUuid(), Boolean.TRUE.equals(receipt.getApplePayCredit()),
                receipt.getApplePayPendingMerchant() != null && !Boolean.TRUE.equals(receipt.getApplePayAnalyzing()));
    }

    private record ImportContext(Long userId, AiAnalysisContext catalog, ImportResult result) {}
    private record PurchaseData(String merchant, BigDecimal amount, LocalDateTime occurredAt) {}
    private record ReviewTarget(VoiceEntryReceiptEntity receipt, boolean credit, PurchaseData data,
            BiConsumer<Category, String> apply) {}
    private record Category(DefaultCategoriesEntity standard, CustomCategoryEntity custom) {}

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
