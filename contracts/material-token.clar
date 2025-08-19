;; FabricFlow Material Token Contract
;; Clarity v2
;; Manages tokenized raw material batches with metadata for textile manufacturing

(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-INSUFFICIENT-BALANCE u101)
(define-constant ERR-INVALID-BATCH-ID u102)
(define-constant ERR-MAX-SUPPLY-REACHED u103)
(define-constant ERR-PAUSED u104)
(define-constant ERR-ZERO-ADDRESS u105)
(define-constant ERR-INVALID-AMOUNT u106)
(define-constant ERR-BATCH-NOT-FOUND u107)
(define-constant ERR-INVALID-METADATA u108)

;; Token metadata constants
(define-constant TOKEN-NAME "FabricFlow Material Token")
(define-constant TOKEN-SYMBOL "FFMT")
(define-constant TOKEN-DECIMALS u6)
(define-constant MAX-SUPPLY u1000000000) ;; 1B tokens max (decimals separate)

;; Contract state
(define-data-var admin principal tx-sender)
(define-data-var paused bool false)
(define-data-var total-supply uint u0)
(define-data-var batch-counter uint u0)

;; Data maps
(define-map batch-balances { owner: principal, batch-id: uint } uint)
(define-map batch-metadata 
  { batch-id: uint } 
  { origin: (string-ascii 64), material-type: (string-ascii 32), quality-grade: (string-ascii 16), weight-kg: uint, sustainability-score: uint }
)
(define-map approved-operators { owner: principal, operator: principal } bool)

;; Private helper: is-admin
(define-private (is-admin)
  (is-eq tx-sender (var-get admin))
)

;; Private helper: ensure not paused
(define-private (ensure-not-paused)
  (asserts! (not (var-get paused)) (err ERR-PAUSED))
)

;; Private helper: validate metadata
(define-private (validate-metadata (metadata { origin: (string-ascii 64), material-type: (string-ascii 32), quality-grade: (string-ascii 16), weight-kg: uint, sustainability-score: uint }))
  (and 
    (> (len (get origin metadata)) u0)
    (> (len (get material-type metadata)) u0)
    (> (len (get quality-grade metadata)) u0)
    (> (get weight-kg metadata) u0)
    (<= (get sustainability-score metadata) u100)
  )
)

;; Transfer admin rights
(define-public (transfer-admin (new-admin principal))
  (begin
    (asserts! (is-admin) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (is-eq new-admin 'SP000000000000000000002Q6VF78)) (err ERR-ZERO-ADDRESS))
    (var-set admin new-admin)
    (ok true)
  )
)

;; Pause/unpause contract
(define-public (set-paused (pause bool))
  (begin
    (asserts! (is-admin) (err ERR-NOT-AUTHORIZED))
    (var-set paused pause)
    (ok pause)
  )
)

;; Approve operator for batch management
(define-public (approve-operator (operator principal))
  (begin
    (ensure-not-paused)
    (asserts! (not (is-eq operator 'SP000000000000000000002Q6VF78)) (err ERR-ZERO-ADDRESS))
    (map-set approved-operators { owner: tx-sender, operator: operator } true)
    (ok true)
  )
)

;; Revoke operator
(define-public (revoke-operator (operator principal))
  (begin
    (ensure-not-paused)
    (map-delete approved-operators { owner: tx-sender, operator: operator })
    (ok true)
  )
)

;; Mint new batch tokens
(define-public (mint-batch (recipient principal) (amount uint) (metadata { origin: (string-ascii 64), material-type: (string-ascii 32), quality-grade: (string-ascii 16), weight-kg: uint, sustainability-score: uint }))
  (begin
    (asserts! (is-admin) (err ERR-NOT-AUTHORIZED))
    (asserts! (not (is-eq recipient 'SP000000000000000000002Q6VF78)) (err ERR-ZERO-ADDRESS))
    (asserts! (> amount u0) (err ERR-INVALID-AMOUNT))
    (asserts! (validate-metadata metadata) (err ERR-INVALID-METADATA))
    (let ((new-supply (+ (var-get total-supply) amount))
          (batch-id (+ (var-get batch-counter) u1)))
      (asserts! (<= new-supply MAX-SUPPLY) (err ERR-MAX-SUPPLY-REACHED))
      (map-set batch-balances { owner: recipient, batch-id: batch-id } amount)
      (map-set batch-metadata { batch-id: batch-id } metadata)
      (var-set total-supply new-supply)
      (var-set batch-counter batch-id)
      (ok batch-id)
    )
  )
)

;; Transfer batch tokens
(define-public (transfer-batch (recipient principal) (batch-id uint) (amount uint))
  (begin
    (ensure-not-paused)
    (asserts! (not (is-eq recipient 'SP000000000000000000002Q6VF78)) (err ERR-ZERO-ADDRESS))
    (asserts! (> amount u0) (err ERR-INVALID-AMOUNT))
    (let ((sender-balance (default-to u0 (map-get? batch-balances { owner: tx-sender, batch-id: batch-id })))
          (is-operator (default-to false (map-get? approved-operators { owner: recipient, operator: tx-sender }))))
      (asserts! (or (is-eq tx-sender recipient) is-operator) (err ERR-NOT-AUTHORIZED))
      (asserts! (>= sender-balance amount) (err ERR-INSUFFICIENT-BALANCE))
      (asserts! (is-some (map-get? batch-metadata { batch-id: batch-id })) (err ERR-BATCH-NOT-FOUND))
      (map-set batch-balances { owner: tx-sender, batch-id: batch-id } (- sender-balance amount))
      (map-set batch-balances { owner: recipient, batch-id: batch-id } (+ amount (default-to u0 (map-get? batch-balances { owner: recipient, batch-id: batch-id }))))
      (ok true)
    )
  )
)

;; Burn batch tokens
(define-public (burn-batch (batch-id uint) (amount uint))
  (begin
    (ensure-not-paused)
    (asserts! (> amount u0) (err ERR-INVALID-AMOUNT))
    (let ((balance (default-to u0 (map-get? batch-balances { owner: tx-sender, batch-id: batch-id }))))
      (asserts! (>= balance amount) (err ERR-INSUFFICIENT-BALANCE))
      (asserts! (is-some (map-get? batch-metadata { batch-id: batch-id })) (err ERR-BATCH-NOT-FOUND))
      (map-set batch-balances { owner: tx-sender, batch-id: batch-id } (- balance amount))
      (var-set total-supply (- (var-get total-supply) amount))
      (ok true)
    )
  )
)

;; Merge batches (same metadata)
(define-public (merge-batches (batch-id-1 uint) (batch-id-2 uint))
  (begin
    (ensure-not-paused)
    (let ((balance-1 (default-to u0 (map-get? batch-balances { owner: tx-sender, batch-id: batch-id-1 })))
          (balance-2 (default-to u0 (map-get? batch-balances { owner: tx-sender, batch-id: batch-id-2 })))
          (metadata-1 (map-get? batch-metadata { batch-id: batch-id-1 }))
          (metadata-2 (map-get? batch-metadata { batch-id: batch-id-2 })))
      (asserts! (and (is-some metadata-1) (is-some metadata-2)) (err ERR-BATCH-NOT-FOUND))
      (asserts! (is-eq (unwrap-panic metadata-1) (unwrap-panic metadata-2)) (err ERR-INVALID-METADATA))
      (asserts! (> (+ balance-1 balance-2) u0) (err ERR-INSUFFICIENT-BALANCE))
      (map-set batch-balances { owner: tx-sender, batch-id: batch-id-1 } (+ balance-1 balance-2))
      (map-delete batch-balances { owner: tx-sender, batch-id: batch-id-2 })
      (map-delete batch-metadata { batch-id: batch-id-2 })
      (ok true)
    )
  )
)

;; Split batch into two
(define-public (split-batch (batch-id uint) (amount uint))
  (begin
    (ensure-not-paused)
    (asserts! (> amount u0) (err ERR-INVALID-AMOUNT))
    (let ((balance (default-to u0 (map-get? batch-balances { owner: tx-sender, batch-id: batch-id })))
          (metadata (map-get? batch-metadata { batch-id: batch-id }))
          (new-batch-id (+ (var-get batch-counter) u1)))
      (asserts! (>= balance amount) (err ERR-INSUFFICIENT-BALANCE))
      (asserts! (is-some metadata) (err ERR-BATCH-NOT-FOUND))
      (map-set batch-balances { owner: tx-sender, batch-id: batch-id } (- balance amount))
      (map-set batch-balances { owner: tx-sender, batch-id: new-batch-id } amount)
      (map-set batch-metadata { batch-id: new-batch-id } (unwrap-panic metadata))
      (var-set batch-counter new-batch-id)
      (ok new-batch-id)
    )
  )
)

;; Read-only: get batch balance
(define-read-only (get-batch-balance (owner principal) (batch-id uint))
  (ok (default-to u0 (map-get? batch-balances { owner: owner, batch-id: batch-id })))
)

;; Read-only: get batch metadata
(define-read-only (get-batch-metadata (batch-id uint))
  (ok (map-get? batch-metadata { batch-id: batch-id }))
)

;; Read-only: get total supply
(define-read-only (get-total-supply)
  (ok (var-get total-supply))
)

;; Read-only: get admin
(define-read-only (get-admin)
  (ok (var-get admin))
)

;; Read-only: is paused
(define-read-only (is-paused)
  (ok (var-get paused))
)

;; Read-only: is operator approved
(define-read-only (is-operator-approved (owner principal) (operator principal))
  (ok (default-to false (map-get? approved-operators { owner: owner, operator: operator })))
)