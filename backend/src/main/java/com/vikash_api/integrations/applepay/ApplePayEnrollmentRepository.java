package com.vikash_api.integrations.applepay;

import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;

interface ApplePayEnrollmentRepository extends JpaRepository<ApplePayEnrollment, String> {
    @Query("select enrollment.user.uuid from ApplePayEnrollment enrollment where enrollment.credentialHash = :hash")
    Optional<UUID> findOwnerUuid(String hash);

    Optional<ApplePayEnrollment> findByCredentialHash(String credentialHash);
}
