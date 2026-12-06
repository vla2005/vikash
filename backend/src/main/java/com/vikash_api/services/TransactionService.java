package com.vikash_api.services;

import com.vikash_api.repositories.CreditCardInvoiceRepository;
import com.vikash_api.dtos.requests.CreditCardInvoicePaymentRequest;

import java.util.List;
import java.util.UUID;
import java.math.BigDecimal;

import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Slice;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.annotation.Propagation;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

import com.vikash_api.dtos.requests.TransactionRequest;
import com.vikash_api.dtos.requests.AiAnalysisContext;
import com.vikash_api.dtos.responses.AccountAnalysisContext;
import com.vikash_api.dtos.responses.AiAnalysisResponse;
import com.vikash_api.dtos.responses.AllAccountsResponse;
import com.vikash_api.dtos.responses.AllCategoriesResponse;
import com.vikash_api.dtos.responses.TransactionSummaryResponse;
import com.vikash_api.dtos.responses.TransactionResponse;
import com.vikash_api.dtos.responses.AccountSummaryResponse;
import com.vikash_api.dtos.responses.CategoryResponse;
import com.vikash_api.dtos.responses.CreditCardReferenceResponse;
import com.vikash_api.exceptions.TransactionNotFoundException;
import com.vikash_api.dtos.responses.CreditCardAnalysisContext;
import com.vikash_api.dtos.responses.FinancialInstitutionResponse;
import com.vikash_api.entities.AccountEntity;
import com.vikash_api.entities.CustomCategoryEntity;
import com.vikash_api.entities.DefaultCategoriesEntity;
import com.vikash_api.entities.TransactionEntity;
import com.vikash_api.entities.UserEntity;

import com.vikash_api.enums.PaymentMethod;
import com.vikash_api.enums.TransactionType;
import com.vikash_api.exceptions.InvalidTransactionException;
import com.vikash_api.exceptions.VoiceAnalysisValidationException;
import com.vikash_api.exceptions.AiAnalysisUnavailableException;
import com.vikash_api.enums.VoiceAnalysisField;
import com.vikash_api.repositories.CreditCardRepository;
import com.vikash_api.repositories.AccountRepository;
import com.vikash_api.repositories.CustomCategoryRepository;
import com.vikash_api.repositories.DefaultCategoryRepository;
import com.vikash_api.repositories.TransactionRepository;
import com.vikash_api.repositories.VoiceEntryReceiptRepository;

import lombok.RequiredArgsConstructor;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;

@lombok.extern.slf4j.Slf4j
@Service
@RequiredArgsConstructor
public class TransactionService {

    private final AuthenticatedUserService authenticatedUserService;
    private final AccountService accountService;
    private final CategoryService categoryService;
    private final AiAnalysisService aiAnalysisService;
    private final AccountRepository accountRepository;
    private final DefaultCategoryRepository defaultCategoryRepository;
    private final CustomCategoryRepository customCategoryRepository;
    private final TransactionRepository transactionRepository;
    private final CreditCardRepository creditCardRepository;
    private final CreditCardPurchaseService creditCardPurchaseService;
    private final CreditCardInvoiceRepository creditCardInvoiceRepository;
    private final CreditCardInvoiceService creditCardInvoiceService;
    private final EntityManager entityManager;
    private final PlatformTransactionManager transactionManager;
    private final AiUsageService aiUsageService;
    private final DebtService debtService;
    private final VoiceEntryReceiptRepository voiceReceipts;
    /** No financial write, including when the analysis contains missing fields. */
    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public AiAnalysisResponse preview(TransactionRequest request) {
        Long userId = authenticatedUserService.getCurrentUserId();
        try (var permit = aiUsageService.acquire(userId)) {
            var read = new TransactionTemplate(transactionManager);
            read.setReadOnly(true);
            return aiAnalysisService.analyze(request.transcription(), read.execute(status -> getAnalysisContext()));
        }
    }

    @Transactional
    public UUID saveReviewed(com.vikash_api.dtos.requests.ReviewedTransactionRequest request) {
        var analysis = request.analysis();
        if (analysis.type() != TransactionType.INCOME && analysis.type() != TransactionType.EXPENSE) {
            throw new InvalidTransactionException("O atalho registra receitas e despesas. Use o app para transferências e faturas.");
        }
        return saveAnalysis(new TransactionRequest(request.transcription()), analysis);
    }

    @Transactional(readOnly = true)
    public TransactionResponse getByUuid(UUID uuid) {
        UserEntity user = authenticatedUserService.getCurrentUser();
        TransactionEntity transaction = transactionRepository.findByUuidAndUserId(uuid, user.getId())
                .orElseThrow(() -> new TransactionNotFoundException("Transação não encontrada."));
        CategoryResponse category = null;
        if (transaction.getCustomCategory() != null) {
            var custom = transaction.getCustomCategory();
            category = new CategoryResponse(custom.getUuid(), custom.getName(), custom.getIcon(), custom.getColor());
        } else if (transaction.getDefaultCategory() != null) {
            var defaults = transaction.getDefaultCategory();
            category = new CategoryResponse(null, defaults.getName(), defaults.getIcon(), defaults.getColor());
        }
        var invoice = transaction.getCreditCardInvoice();
        CreditCardReferenceResponse creditCard = null;
        if (invoice != null) {
            var card = invoice.getCreditCard();
            var institution = card.getFinancialInstitution();
            creditCard = new CreditCardReferenceResponse(card.getUuid(), card.getLastFourDigits(),
                    new FinancialInstitutionResponse(institution.getId(), institution.getName(), institution.getLogoUrl()));
        }
        return new TransactionResponse(transaction.getUuid(), transaction.getDescription(), transaction.getAmount(),
                transaction.getType(), transaction.getPaymentMethod(), transaction.getOccurredAt(),
                accountSummary(transaction.getAccount()), accountSummary(transaction.getDestinationAccount()), category,
                creditCard, invoice == null ? null : invoice.getUuid(), transaction.getTranscription(),
                transaction.getCreatedAt(), transaction.getUpdatedAt(), transaction.getDebt() != null,
                category == null && voiceReceipts.existsByUserIdAndFinancialUuidAndApplePayPendingMerchant(
                        user.getId(), uuid, transaction.getDescription()));
    }

    private AccountSummaryResponse accountSummary(AccountEntity account) {
        if (account == null) { return null; }
        var institution = account.getFinancialInstitution();
        return new AccountSummaryResponse(account.getUuid(), account.getDescription(), account.getType(),
                institution == null ? null : new FinancialInstitutionResponse(institution.getId(),
                        institution.getName(), institution.getLogoUrl()));
    }

    @Transactional
    public void delete(UUID uuid) {
        Long userId = authenticatedUserService.getCurrentUser().getId();
        var transaction = transactionRepository.findOwnedForUpdate(uuid, userId)
                .orElseThrow(() -> new TransactionNotFoundException("Transação não encontrada."));
        if (transaction.getType() == TransactionType.INVOICE_PAYMENT) {
            creditCardInvoiceService.reversePayment(transaction, userId);
        } else {
            if (transaction.getDebt() != null) {
                debtService.reverseInstallment(transaction, userId);
            }
            UUID accountUuid = transaction.getAccount().getUuid();
            var destination = transaction.getDestinationAccount();
            AccountEntity account;
            AccountEntity destinationAccount = null;
            // Usa a mesma ordem do cadastro para bloquear transferências entre duas contas.
            if (destination != null && destination.getUuid().compareTo(accountUuid) < 0) {
                destinationAccount = getAccountForUpdate(destination.getUuid(), userId);
                account = getAccountForUpdate(accountUuid, userId);
            } else {
                account = getAccountForUpdate(accountUuid, userId);
                if (destination != null) { destinationAccount = getAccountForUpdate(destination.getUuid(), userId); }
            }
            updateBalances(account, destinationAccount, transaction.getType(), transaction.getAmount().negate());
        }
        transactionRepository.delete(transaction);
    }

    @Transactional(propagation = Propagation.NOT_SUPPORTED)
    public void create(TransactionRequest request) {
        Long userId = authenticatedUserService.getCurrentUserId();
        try (var permit = aiUsageService.acquire(userId)) {
            var read = new TransactionTemplate(transactionManager);
            read.setReadOnly(true);
            log.info("event=voice.context.read-start");
            AiAnalysisContext context = read.execute(status -> getAnalysisContext());
            log.info("event=voice.context.loaded accounts={} cards={} invoices={} defaultCategories={} customCategories={}", context.accounts().size(), context.creditCards().size(), context.creditCardInvoices().size(), context.defaultCategories().size(), context.customCategories().size());
            AiAnalysisResponse analysis = aiAnalysisService.analyze(request.transcription(), context);
            var write = new TransactionTemplate(transactionManager);
            log.info("event=voice.transaction.write-start");
            write.executeWithoutResult(status -> saveAnalysis(request, analysis));
            log.info("event=voice.transaction.committed");
        }
    }

    private AiAnalysisContext getAnalysisContext() {
        UserEntity currentUser = authenticatedUserService.getCurrentUser();
        AllAccountsResponse accounts = accountService.get();

        List<AccountAnalysisContext> analysisAccounts = accounts.accounts()
                .stream()
                .map(account -> new AccountAnalysisContext(
                        account.uuid(),
                        account.description(),
                        account.type(),
                        account.financialInstitution()))
                .toList();

        AllCategoriesResponse categories = categoryService.get();
        List<CreditCardAnalysisContext> analysisCards = creditCardRepository.findByUserIdAndActiveTrue(currentUser.getId())
                .stream().map(card -> {
                    var institution = card.getFinancialInstitution();
                    return new CreditCardAnalysisContext(card.getUuid(), card.getLastFourDigits(),
                            new FinancialInstitutionResponse(institution.getId(), institution.getName(), institution.getLogoUrl()));
                }).toList();
        AiAnalysisContext context = new AiAnalysisContext(
                analysisAccounts,
                analysisCards,
                categories.defaultCategories(),
                categories.customCategories(),
                creditCardInvoiceRepository.findAnalysisContextByUserId(currentUser.getId()));
        // Também limpa o contexto do OpenEntityManagerInView usado nas requisições web.
        entityManager.clear();
        return context;
    }

    /** Persists an already validated structured expense without invoking AI or using a transcription as input. */
    @Transactional
    public UUID createStructured(AiAnalysisResponse analysis, Long defaultCategoryId) {
        if (analysis == null || analysis.type() != TransactionType.EXPENSE) {
            throw new InvalidTransactionException("O lançamento estruturado deve ser uma despesa.");
        }
        return saveAnalysis(new TransactionRequest("Abastecimento registrado pelo FuelLog."), analysis, defaultCategoryId);
    }
    private UUID saveAnalysis(TransactionRequest request, AiAnalysisResponse analysis) {
        return saveAnalysis(request, analysis, null);
    }

    private UUID saveAnalysis(TransactionRequest request, AiAnalysisResponse analysis, Long defaultCategoryId) {
        // Reconsulta o usuário e os dados escolhidos após a análise; nenhuma entidade vem do contexto.
        UserEntity currentUser = authenticatedUserService.getCurrentUser();
        log.info("event=voice.analysis.validate-start");
        validateAnalysis(analysis);
        log.info("event=voice.analysis.valid");
        if (analysis.type() == TransactionType.INVOICE_PAYMENT) {
            var paymentRequest = new CreditCardInvoicePaymentRequest(
                    analysis.accountUuid(), analysis.paymentMethod(), analysis.occurredAt());
            creditCardInvoiceService.payFromVoice(analysis.creditCardInvoiceUuid(),
                    analysis.creditCardUuid(), paymentRequest, analysis.amount(), request.transcription());
            return null;
        }
        boolean creditPurchase = analysis.paymentMethod() == PaymentMethod.CREDIT_CARD;
        AccountEntity account = null;
        AccountEntity destinationAccount = null;
        DefaultCategoriesEntity defaultCategory = null;
        CustomCategoryEntity customCategory = null;

        if (!creditPurchase) {
            // Sempre bloqueia as duas contas na mesma ordem para evitar conflitos entre transferências.
            if (analysis.destinationAccountUuid() != null
                    && analysis.destinationAccountUuid().compareTo(analysis.accountUuid()) < 0) {
                destinationAccount = getAccountForUpdate(analysis.destinationAccountUuid(), currentUser.getId());
                account = getAccountForUpdate(analysis.accountUuid(), currentUser.getId());
            } else {
                account = getAccountForUpdate(analysis.accountUuid(), currentUser.getId());
                if (analysis.destinationAccountUuid() != null) {
                    destinationAccount = getAccountForUpdate(analysis.destinationAccountUuid(), currentUser.getId());
                }
            }
        }

        if (defaultCategoryId != null) {
            if (analysis.customCategoryUuid() != null) { throw new InvalidTransactionException("Escolha apenas uma categoria."); }
            defaultCategory = defaultCategoryRepository.findById(defaultCategoryId)
                    .orElseThrow(() -> new InvalidTransactionException("Categoria padrão não encontrada."));
        } else if (analysis.defaultCategoryName() != null) {
            defaultCategory = defaultCategoryRepository.findByName(analysis.defaultCategoryName())
                    .orElseThrow(() -> new InvalidTransactionException("Categoria padrão não encontrada."));
        }

        if (analysis.customCategoryUuid() != null) {
            customCategory = customCategoryRepository.findByUuidAndUserId(analysis.customCategoryUuid(), currentUser.getId())
                    .orElseThrow(() -> new InvalidTransactionException("Categoria personalizada não encontrada."));
        }

        if (creditPurchase) {
            return creditCardPurchaseService.create(analysis, defaultCategory, customCategory, request.transcription());
        }

        TransactionEntity transaction = new TransactionEntity();
        transaction.setUser(currentUser);
        transaction.setAccount(account);
        transaction.setDescription(analysis.description());
        transaction.setAmount(analysis.amount());
        transaction.setType(analysis.type());
        transaction.setPaymentMethod(analysis.paymentMethod());
        transaction.setDefaultCategory(defaultCategory);
        transaction.setCustomCategory(customCategory);
        transaction.setDestinationAccount(destinationAccount);
        transaction.setOccurredAt(analysis.occurredAt());
        transaction.setTranscription(request.transcription());

        transactionRepository.save(transaction);
        log.info("event=voice.transaction.entity-saved");
        updateBalances(account, destinationAccount, analysis.type(), analysis.amount());
        log.info("event=voice.transaction.balances-updated");
        return transaction.getUuid();
    }

    private AccountEntity getAccountForUpdate(UUID uuid, Long userId) {
        AccountEntity account = accountRepository.findOwnedForUpdate(uuid, userId)
                .orElseThrow(() -> new InvalidTransactionException("Conta não encontrada."));
        // As contas já foram lidas para o contexto da IA; recarrega o saldo atual após o bloqueio.
        entityManager.refresh(account, LockModeType.PESSIMISTIC_WRITE);
        return account;
    }

    private void updateBalances(AccountEntity account, AccountEntity destinationAccount,
            TransactionType type, BigDecimal amount) {
        if (type == TransactionType.INCOME) {
            account.setBalance(account.getBalance().add(amount));
        } else if (type == TransactionType.EXPENSE) {
            account.setBalance(account.getBalance().subtract(amount));
        } else if (type == TransactionType.TRANSFER) {
            account.setBalance(account.getBalance().subtract(amount));
            destinationAccount.setBalance(destinationAccount.getBalance().add(amount));
        }
    }

    @Transactional (readOnly = true)
    public Slice<TransactionSummaryResponse> getSummaries(int page, int size) {
        UserEntity currentUser = authenticatedUserService.getCurrentUser();
        Pageable pageable = Pageable.ofSize(size).withPage(page);
        return transactionRepository.findSummariesByUserId(currentUser.getId(), pageable);
    }

    private void validateInvoicePayment(AiAnalysisResponse analysis) {
        if (analysis.accountUuid() == null || analysis.creditCardUuid() == null
                || analysis.creditCardInvoiceUuid() == null || analysis.occurredAt() == null
                || analysis.paymentMethod() == null || analysis.paymentMethod() == PaymentMethod.CREDIT_CARD) {
            throw new InvalidTransactionException("Informe a fatura, o cartão, a conta e a data do pagamento.");
        }
        if (analysis.destinationAccountUuid() != null || analysis.defaultCategoryName() != null
                || analysis.customCategoryUuid() != null || !Integer.valueOf(1).equals(analysis.installmentCount())) {
            throw new InvalidTransactionException("Pagamento de fatura não deve ter categoria, conta de destino ou parcelas.");
        }
        if (analysis.amount() != null && (analysis.amount().signum() <= 0
                || analysis.amount().stripTrailingZeros().scale() > 2
                || analysis.amount().compareTo(new BigDecimal("9999999999999.99")) > 0)) {
            throw new InvalidTransactionException("O valor informado para o pagamento é inválido.");
        }
    }

    private void validateAnalysis(AiAnalysisResponse analysis) {
        if (analysis == null) { throw new AiAnalysisUnavailableException("A IA não retornou uma análise."); }
        // Uma forma de parcelamento não suportada precisa ser corrigida antes de identificar a conta.
        if (analysis.type() != TransactionType.INVOICE_PAYMENT && analysis.installmentCount() != null
                && analysis.installmentCount() > 1 && analysis.paymentMethod() != null
                && analysis.paymentMethod() != PaymentMethod.CREDIT_CARD) {
            throw new InvalidTransactionException("Parcelamentos são permitidos somente no cartão de crédito.");
        }
        var missing = new java.util.LinkedHashSet<VoiceAnalysisField>();
        if (analysis.missingFields() != null) {
            for (String field : analysis.missingFields()) {
                try { missing.add(VoiceAnalysisField.fromField(field)); }
                catch (IllegalArgumentException ex) { throw new AiAnalysisUnavailableException("A IA retornou um campo de análise desconhecido.", ex); }
            }
        }
        // A validação do backend complementa a lista da IA antes de qualquer gravação.
        boolean invoicePayment = analysis.type() == TransactionType.INVOICE_PAYMENT;
        if (!invoicePayment) {
            if (analysis.description() == null || analysis.description().isBlank()) { missing.add(VoiceAnalysisField.DESCRIPTION); }
            if (analysis.amount() == null) { missing.add(VoiceAnalysisField.AMOUNT); }
        }
        if (analysis.type() == null) { missing.add(VoiceAnalysisField.TYPE); }
        if (analysis.paymentMethod() == null) { missing.add(VoiceAnalysisField.PAYMENT_METHOD); }
        if (analysis.occurredAt() == null) { missing.add(VoiceAnalysisField.OCCURRED_AT); }
        if (analysis.installmentCount() == null) { missing.add(VoiceAnalysisField.INSTALLMENT_COUNT); }
        if (invoicePayment) {
            if (analysis.accountUuid() == null) { missing.add(VoiceAnalysisField.ACCOUNT); }
            if (analysis.creditCardUuid() == null) { missing.add(VoiceAnalysisField.CREDIT_CARD); }
            if (analysis.creditCardInvoiceUuid() == null) { missing.add(VoiceAnalysisField.CREDIT_CARD_INVOICE); }
        } else if (analysis.paymentMethod() == PaymentMethod.CREDIT_CARD) {
            if (analysis.creditCardUuid() == null) { missing.add(VoiceAnalysisField.CREDIT_CARD); }
        } else if (analysis.accountUuid() == null) { missing.add(VoiceAnalysisField.ACCOUNT); }
        if (analysis.type() == TransactionType.TRANSFER && analysis.destinationAccountUuid() == null) {
            missing.add(VoiceAnalysisField.DESTINATION_ACCOUNT);
        }
        if (!missing.isEmpty()) {
            log.info("event=voice.analysis.requires-review fields={}", missing.stream().map(VoiceAnalysisField::field).toList());
            throw new VoiceAnalysisValidationException(missing);
        }
        if (analysis.type() == TransactionType.INVOICE_PAYMENT) {
            validateInvoicePayment(analysis);
            return;
        }
        if (analysis.creditCardInvoiceUuid() != null) {
            throw new InvalidTransactionException("Somente pagamentos de fatura podem indicar uma fatura existente.");
        }
        if (analysis.installmentCount() == null || analysis.installmentCount() < 1 || analysis.installmentCount() > 120) {
            throw new InvalidTransactionException("A quantidade de parcelas deve estar entre 1 e 120.");
        }
        if (analysis.installmentCount() > 1 && analysis.paymentMethod() != PaymentMethod.CREDIT_CARD) {
            throw new InvalidTransactionException("Parcelamentos são permitidos somente no cartão de crédito.");
        }
        if (analysis.description() == null || analysis.description().isBlank() || analysis.description().length() > 255
                || analysis.amount() == null || analysis.amount().signum() <= 0
                || analysis.amount().stripTrailingZeros().scale() > 2
                || analysis.amount().compareTo(new BigDecimal("9999999999999.99")) > 0
                || analysis.type() == null || analysis.paymentMethod() == null || analysis.occurredAt() == null) {
            throw new InvalidTransactionException("A análise retornou dados incompletos ou inválidos para o lançamento.");
        }
        if (analysis.defaultCategoryName() != null && analysis.customCategoryUuid() != null) {
            throw new InvalidTransactionException("O lançamento deve usar apenas uma categoria.");
        }

        if (analysis.amount().compareTo(new BigDecimal("0.01").multiply(BigDecimal.valueOf(analysis.installmentCount()))) < 0) {
            throw new InvalidTransactionException("O valor de cada parcela deve ser pelo menos R$ 0,01.");
        }
        if (analysis.paymentMethod() == PaymentMethod.CREDIT_CARD) {
            if (analysis.type() != TransactionType.EXPENSE || analysis.creditCardUuid() == null
                    || analysis.accountUuid() != null || analysis.destinationAccountUuid() != null) {
                throw new InvalidTransactionException("Uma compra no crédito deve identificar um cartão cadastrado, sem usar uma conta bancária.");
            }
        } else if (analysis.accountUuid() == null || analysis.creditCardUuid() != null) {
            throw new InvalidTransactionException("Informe a conta utilizada para esse pagamento.");
        }
        if (analysis.type() == TransactionType.TRANSFER) {
            if (analysis.destinationAccountUuid() == null || analysis.destinationAccountUuid().equals(analysis.accountUuid())) {
                throw new InvalidTransactionException("Transferências precisam de duas contas próprias distintas.");
            }
        } else if (analysis.destinationAccountUuid() != null) {
            throw new InvalidTransactionException("Somente transferências entre suas contas podem ter conta de destino.");
        }
    }
}
