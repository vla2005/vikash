package com.vikash_api.integrations.applepay;

import com.vikash_api.enums.PaymentMethod;
import jakarta.validation.Valid;
import jakarta.validation.constraints.*;
import java.math.BigDecimal;
import java.time.LocalDateTime;
import java.util.UUID;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/apple-pay")
@RequiredArgsConstructor
public class ApplePayController {
    private final ApplePayService applePay;

    @GetMapping("/settings")
    public Settings settings(@RequestHeader(HttpHeaders.AUTHORIZATION) String authorization) {
        return applePay.settings(authorization);
    }

    @PutMapping("/settings")
    public ResponseEntity<Activation> enable(@RequestHeader(HttpHeaders.AUTHORIZATION) String authorization,
            @Valid @RequestBody Destination destination) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(applePay.enable(authorization, destination));
    }

    @DeleteMapping("/settings")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void disable(@RequestHeader(HttpHeaders.AUTHORIZATION) String authorization) {
        applePay.disable(authorization);
    }

    @PostMapping("/purchases")
    public ResponseEntity<ImportResult> importPurchase(
            @RequestHeader(name = HttpHeaders.AUTHORIZATION, required = false) String authorization,
            @RequestHeader(name = HttpHeaders.ACCEPT, required = false) String accept,
            @Valid @RequestBody Purchase purchase) {
        var result = applePay.importPurchase(authorization, purchase);
        // Installed versions before description review expect a 204 response.
        return "application/json".equals(accept)
                ? ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(result)
                : ResponseEntity.noContent().build();
    }

    @PutMapping("/reviews/{uuid}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void describe(@PathVariable UUID uuid, @Valid @RequestBody DescriptionReview review) {
        applePay.describe(uuid, review.description().strip());
    }

    @GetMapping("/reviews/{uuid}")
    public ImportResult review(@PathVariable UUID uuid) {
        return applePay.review(uuid);
    }

    public record Destination(@NotNull UUID destinationUuid, @NotNull PaymentMethod kind) {}
    public record Settings(boolean enabled, UUID destinationUuid, PaymentMethod kind, UUID activationId) {}
    public record Activation(UUID activationId, String credential) {}
    public record ImportResult(UUID uuid, boolean credit, boolean needsDescription) {}
    public record DescriptionReview(@NotBlank @Size(max = 255) String description) {}

    public record Purchase(
            @NotNull UUID requestId,
            @Size(max = 200) @Pattern(regexp = "\\P{Cntrl}+") String walletTransactionId,
            @NotBlank @Size(max = 255) String merchant,
            @NotNull @DecimalMin("0.01") @Digits(integer = 13, fraction = 2) BigDecimal amount,
            @NotNull @Pattern(regexp = "BRL", message = "A integração aceita compras em reais.") String currency,
            @NotNull LocalDateTime occurredAt) {}
}
