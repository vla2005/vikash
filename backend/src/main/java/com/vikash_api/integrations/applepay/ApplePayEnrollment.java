package com.vikash_api.integrations.applepay;

import com.vikash_api.entities.UserEntity;
import com.vikash_api.enums.PaymentMethod;
import jakarta.persistence.*;
import java.util.UUID;
import lombok.Getter;
import lombok.Setter;

@Entity
@Table(name = "apple_pay_enrollments")
@Getter
@Setter
public class ApplePayEnrollment {
    @Id
    @Column(length = 36)
    private String familyId;
    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "user_id", nullable = false)
    private UserEntity user;
    @Column(nullable = false, unique = true, length = 64)
    private String credentialHash;
    @Column(nullable = false)
    private UUID activationId;
    @Column(nullable = false)
    private UUID destinationUuid;
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private PaymentMethod kind;
}
