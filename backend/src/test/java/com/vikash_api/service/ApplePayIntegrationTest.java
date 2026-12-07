package com.vikash_api.service;

import com.vikash_api.entities.AccountEntity;
import com.vikash_api.entities.CustomCategoryEntity;
import com.vikash_api.entities.CreditCardEntity;
import com.vikash_api.entities.FinancialInstitutionEntity;
import com.vikash_api.entities.RefreshTokenEntity;
import com.vikash_api.entities.UserEntity;
import com.vikash_api.enums.AccountType;
import com.vikash_api.enums.PaymentMethod;
import com.vikash_api.enums.TransactionType;
import com.vikash_api.dtos.responses.AiAnalysisResponse;
import com.vikash_api.repositories.AccountRepository;
import com.vikash_api.repositories.CustomCategoryRepository;
import com.vikash_api.repositories.CreditCardInstallmentRepository;
import com.vikash_api.repositories.CreditCardPurchaseRepository;
import com.vikash_api.repositories.CreditCardRepository;
import com.vikash_api.repositories.InstitutionRepository;
import com.vikash_api.repositories.RefreshTokenRepository;
import com.vikash_api.repositories.UserRepository;
import com.vikash_api.repositories.TransactionRepository;
import com.vikash_api.services.AiAnalysisService;
import com.vikash_api.services.JwtService;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.util.ReflectionTestUtils;
import tools.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.contains;
import static org.mockito.Mockito.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@SpringBootTest(properties = "spring.datasource.url=jdbc:h2:mem:apple-pay;DB_CLOSE_DELAY=-1")
@AutoConfigureMockMvc
class ApplePayIntegrationTest {
    private static final String SETTINGS = "/api/apple-pay/settings";
    private static final String IMPORT = "/api/apple-pay/purchases";
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired UserRepository users;
    @Autowired AccountRepository accounts;
    @Autowired RefreshTokenRepository sessions;
    @Autowired TransactionRepository transactions;
    @Autowired CustomCategoryRepository categories;
    @Autowired CreditCardRepository cards;
    @Autowired CreditCardPurchaseRepository purchases;
    @Autowired CreditCardInstallmentRepository installments;
    @Autowired InstitutionRepository institutions;
    @Autowired JwtService jwt;
    @MockitoBean AiAnalysisService ai;
    private AccountEntity account;
    private RefreshTokenEntity session;
    private String bearer;

    @BeforeEach
    void setup() {
        var user = users.saveAndFlush(UserEntity.builder()
                .name("Apple Pay").email(UUID.randomUUID() + "@example.test").password("test-only").build());
        session = sessions.saveAndFlush(RefreshTokenEntity.builder().user(user)
                .familyId(UUID.randomUUID().toString()).tokenHash(jwt.hashToken(UUID.randomUUID().toString()))
                .expiresAt(Instant.now().plusSeconds(3600)).build());
        bearer = "Bearer " + jwt.generateAccessToken(user, session.getFamilyId());
        account = new AccountEntity();
        account.setUser(user);
        account.setDescription("Conta teste");
        account.setType(AccountType.CARTEIRA);
        account.setBalance(new BigDecimal("100.00"));
        account.setActive(true);
        account = accounts.saveAndFlush(account);
    }

    @Test
    void defaultsToDisabledAndRequiresOptIn() throws Exception {
        mvc.perform(get(SETTINGS).header("Authorization", bearer))
                .andExpect(status().isOk()).andExpect(jsonPath("$.enabled").value(false));
        mvc.perform(purchase("ApplePay " + "a".repeat(43), purchaseBody("BRL")))
                .andExpect(status().isUnauthorized());
        assertBalance("100.00");
    }

    @Test
    void importsOnceIntoSelectedAccountAndRevokesOnDisable() throws Exception {
        var credential = enable();
        var body = purchaseBody("BRL");
        mvc.perform(purchase(credential, body)).andExpect(status().isNoContent());
        mvc.perform(purchase(credential, body)).andExpect(status().isNoContent());
        assertBalance("74.50");

        mvc.perform(delete(SETTINGS).header("Authorization", bearer)).andExpect(status().isNoContent());
        mvc.perform(purchase(credential, purchaseBody("BRL"))).andExpect(status().isUnauthorized());
        assertBalance("74.50");
    }

    @Test
    void geminiCategorizesPaymentWithoutChangingItsAmountOrDestination() throws Exception {
        var category = new CustomCategoryEntity();
        category.setUser(account.getUser());
        category.setName("Mercado de teste");
        category.setIcon("cart");
        category.setColor("#112233");
        category = categories.saveAndFlush(category);
        when(ai.analyzeApplePay(contains("Mercado"), any())).thenReturn(new AiAnalysisResponse(
                "Outro texto", BigDecimal.ONE, TransactionType.INCOME, PaymentMethod.PIX, LocalDateTime.now(),
                UUID.randomUUID(), null, null, null, category.getUuid(), 1, List.of()));
        var credential = enable();
        var purchase = purchaseBody("BRL");
        mvc.perform(purchase(credential, purchase)).andExpect(status().isNoContent());
        mvc.perform(purchase(credential, purchase)).andExpect(status().isNoContent());
        var expense = transactions.findAll().stream().filter(entry -> account.getId().equals(entry.getAccount().getId()))
                .findFirst().orElseThrow();
        assertThat(expense.getDescription()).isEqualTo("Mercado");
        assertThat(expense.getPaymentMethod()).isEqualTo(PaymentMethod.DEBIT_CARD);
        assertThat(expense.getOccurredAt()).isEqualTo("2026-12-04T12:30:00");
        // Query the category FK without dereferencing a lazy association outside a transaction.
        assertThat(expense.getCustomCategory()).isNotNull();
        assertBalance("74.50");
        verify(ai, times(1)).analyzeApplePay(contains("Mercado"), any());
    }

    @Test
    void credentialIsScopedAndRejectsExpiredSessionsAndOtherCurrencies() throws Exception {
        var credential = enable();
        mvc.perform(get("/api/account").header("Authorization", credential)).andExpect(status().isUnauthorized());
        mvc.perform(purchase(credential, purchaseBody("USD"))).andExpect(status().isBadRequest());
        session.setRevoked(true);
        sessions.saveAndFlush(session);
        mvc.perform(purchase(credential, purchaseBody("BRL"))).andExpect(status().isUnauthorized());
        assertBalance("100.00");
    }

    @Test
    void creditUsesTheLinkedCardInvoiceAndWalletIdDeduplicatesSeparateInvocations() throws Exception {
        var bank = new FinancialInstitutionEntity();
        ReflectionTestUtils.setField(bank, "name", "Banco para teste");
        ReflectionTestUtils.setField(bank, "logoUrl", "/test.svg");
        var card = new CreditCardEntity();
        card.setUser(account.getUser());
        card.setFinancialInstitution(institutions.saveAndFlush(bank));
        card.setLastFourDigits(4321);
        card.setCreditLimit(new BigDecimal("1000.00"));
        card.setClosingDay(20);
        card.setDueDay(28);
        card = cards.saveAndFlush(card);
        var credential = enable("CREDIT_CARD", card.getUuid());
        var body = new java.util.HashMap<String, Object>(Map.of("walletTransactionId", "wallet-event-1",
                "requestId", UUID.randomUUID(), "merchant", "Café", "amount", new BigDecimal("15.00"),
                "currency", "BRL", "occurredAt", "2026-12-04T10:30:00"));
        mvc.perform(purchase(credential, json.writeValueAsString(body))).andExpect(status().isNoContent());
        body.put("requestId", UUID.randomUUID());
        body.put("occurredAt", "2026-12-04T10:31:00");
        mvc.perform(purchase(credential, json.writeValueAsString(body))).andExpect(status().isNoContent());
        var entries = purchases.findAll();
        assertThat(entries).hasSize(1);
        var entry = entries.getFirst();
        var posted = installments.findByPurchaseId(entry.getId());
        assertThat(posted).hasSize(1);
        assertThat(posted.getFirst().getAmount()).isEqualByComparingTo("15.00");
        assertThat(posted.getFirst().getCreditCardInvoice().getCreditCard().getId()).isEqualTo(card.getId());
        assertBalance("100.00");
    }

    private String enable() throws Exception {
        return enable("DEBIT_CARD", account.getUuid());
    }

    private String enable(String kind, UUID destination) throws Exception {
        var result = mvc.perform(put(SETTINGS).header("Authorization", bearer)
                .contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("kind", kind, "destinationUuid", destination))))
                .andExpect(status().isOk()).andExpect(jsonPath("$.credential").isString()).andReturn();
        return "ApplePay " + json.readTree(result.getResponse().getContentAsString()).get("credential").asText();
    }

    private String purchaseBody(String currency) {
        return json.writeValueAsString(Map.of("requestId", UUID.randomUUID(), "merchant", "Mercado",
                "amount", new BigDecimal("25.50"), "currency", currency, "occurredAt", "2026-12-04T12:30:00"));
    }

    private org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder purchase(String authorization, String body) {
        return post(IMPORT).header("Authorization", authorization).contentType(MediaType.APPLICATION_JSON).content(body);
    }

    private void assertBalance(String expected) {
        assertThat(accounts.findById(account.getId()).orElseThrow().getBalance()).isEqualByComparingTo(expected);
    }
}
