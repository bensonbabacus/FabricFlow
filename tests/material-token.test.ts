import { describe, it, expect, beforeEach } from "vitest";

interface BatchMetadata {
  origin: string;
  materialType: string;
  qualityGrade: string;
  weightKg: bigint;
  sustainabilityScore: bigint;
}

interface MockContract {
  admin: string;
  paused: boolean;
  totalSupply: bigint;
  batchCounter: bigint;
  MAX_SUPPLY: bigint;
  balances: Map<string, Map<number, bigint>>;
  metadata: Map<number, BatchMetadata>;
  operators: Map<string, Map<string, boolean>>;
  isAdmin(caller: string): boolean;
  setPaused(caller: string, pause: boolean): { value: boolean } | { error: number };
  mintBatch(caller: string, recipient: string, amount: bigint, metadata: BatchMetadata): { value: number } | { error: number };
  transferBatch(caller: string, recipient: string, batchId: number, amount: bigint): { value: boolean } | { error: number };
  burnBatch(caller: string, batchId: number, amount: bigint): { value: boolean } | { error: number };
  mergeBatches(caller: string, batchId1: number, batchId2: number): { value: boolean } | { error: number };
  splitBatch(caller: string, batchId: number, amount: bigint): { value: number } | { error: number };
  approveOperator(caller: string, operator: string): { value: boolean } | { error: number };
}

const mockContract: MockContract = {
  admin: "ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM",
  paused: false,
  totalSupply: 0n,
  batchCounter: 0n,
  MAX_SUPPLY: 1_000_000_000n,
  balances: new Map(),
  metadata: new Map(),
  operators: new Map(),

  isAdmin(caller: string) {
    return caller === this.admin;
  },

  setPaused(caller: string, pause: boolean) {
    if (!this.isAdmin(caller)) return { error: 100 };
    this.paused = pause;
    return { value: pause };
  },

  mintBatch(caller: string, recipient: string, amount: bigint, metadata: BatchMetadata) {
    if (!this.isAdmin(caller)) return { error: 100 };
    if (recipient === "SP000000000000000000002Q6VF78") return { error: 105 };
    if (amount <= 0n) return { error: 106 };
    if (this.totalSupply + amount > this.MAX_SUPPLY) return { error: 103 };
    if (!metadata.origin || !metadata.materialType || !metadata.qualityGrade || metadata.weightKg <= 0n || metadata.sustainabilityScore > 100n) {
      return { error: 108 };
    }
    const batchId = Number(this.batchCounter) + 1;
    const ownerBalances = this.balances.get(recipient) || new Map();
    ownerBalances.set(batchId, (ownerBalances.get(batchId) || 0n) + amount);
    this.balances.set(recipient, ownerBalances);
    this.metadata.set(batchId, metadata);
    this.totalSupply += amount;
    this.batchCounter = BigInt(batchId);
    return { value: batchId };
  },

  transferBatch(caller: string, recipient: string, batchId: number, amount: bigint) {
    if (this.paused) return { error: 104 };
    if (recipient === "SP000000000000000000002Q6VF78") return { error: 105 };
    if (amount <= 0n) return { error: 106 };
    if (!this.metadata.has(batchId)) return { error: 107 };
    const callerBalances = this.balances.get(caller) || new Map();
    const callerBalance = callerBalances.get(batchId) || 0n;
    const operatorMap = this.operators.get(recipient) || new Map();
    const isOperator = operatorMap.get(caller) || false;
    if (!isOperator && caller !== recipient) return { error: 100 };
    if (callerBalance < amount) return { error: 101 };
    callerBalances.set(batchId, callerBalance - amount);
    this.balances.set(caller, callerBalances);
    const recipientBalances = this.balances.get(recipient) || new Map();
    recipientBalances.set(batchId, (recipientBalances.get(batchId) || 0n) + amount);
    this.balances.set(recipient, recipientBalances);
    return { value: true };
  },

  burnBatch(caller: string, batchId: number, amount: bigint) {
    if (this.paused) return { error: 104 };
    if (amount <= 0n) return { error: 106 };
    if (!this.metadata.has(batchId)) return { error: 107 };
    const callerBalances = this.balances.get(caller) || new Map();
    const balance = callerBalances.get(batchId) || 0n;
    if (balance < amount) return { error: 101 };
    callerBalances.set(batchId, balance - amount);
    this.balances.set(caller, callerBalances);
    this.totalSupply -= amount;
    return { value: true };
  },

  mergeBatches(caller: string, batchId1: number, batchId2: number) {
    if (this.paused) return { error: 104 };
    if (!this.metadata.has(batchId1) || !this.metadata.has(batchId2)) return { error: 107 };
    const metadata1 = this.metadata.get(batchId1)!;
    const metadata2 = this.metadata.get(batchId2)!;
    if (JSON.stringify(metadata1) !== JSON.stringify(metadata2)) return { error: 108 };
    const callerBalances = this.balances.get(caller) || new Map();
    const balance1 = callerBalances.get(batchId1) || 0n;
    const balance2 = callerBalances.get(batchId2) || 0n;
    if (balance1 + balance2 <= 0n) return { error: 101 };
    callerBalances.set(batchId1, balance1 + balance2);
    callerBalances.delete(batchId2);
    this.balances.set(caller, callerBalances);
    this.metadata.delete(batchId2);
    return { value: true };
  },

  splitBatch(caller: string, batchId: number, amount: bigint) {
    if (this.paused) return { error: 104 };
    if (amount <= 0n) return { error: 106 };
    if (!this.metadata.has(batchId)) return { error: 107 };
    const callerBalances = this.balances.get(caller) || new Map();
    const balance = callerBalances.get(batchId) || 0n;
    if (balance < amount) return { error: 101 };
    const newBatchId = Number(this.batchCounter) + 1;
    callerBalances.set(batchId, balance - amount);
    callerBalances.set(newBatchId, amount);
    this.balances.set(caller, callerBalances);
    this.metadata.set(newBatchId, this.metadata.get(batchId)!);
    this.batchCounter = BigInt(newBatchId);
    return { value: newBatchId };
  },

  approveOperator(caller: string, operator: string) {
    if (this.paused) return { error: 104 };
    if (operator === "SP000000000000000000002Q6VF78") return { error: 105 };
    const operatorMap = this.operators.get(caller) || new Map();
    operatorMap.set(operator, true);
    this.operators.set(caller, operatorMap);
    return { value: true };
  },
};

describe("FabricFlow Material Token", () => {
  const user1 = "ST2CY5AA2Z7N0K6S4SVT2K8Z3X0K1N3B3M4P5Q6R7";
  const user2 = "ST3NBRSFKX28F0K1N3B3M4P5Q6R7S8T9U0V1W2X3Y";
  const metadata: BatchMetadata = {
    origin: "India",
    materialType: "Cotton",
    qualityGrade: "Organic",
    weightKg: 1000n,
    sustainabilityScore: 85n,
  };

  beforeEach(() => {
    mockContract.admin = "ST1PQHQKV0RJXZFY1DGX8MNSNYVE3VGZJSRTPGZGM";
    mockContract.paused = false;
    mockContract.totalSupply = 0n;
    mockContract.batchCounter = 0n;
    mockContract.balances = new Map();
    mockContract.metadata = new Map();
    mockContract.operators = new Map();
  });

  it("should mint a new batch when called by admin", () => {
    const result = mockContract.mintBatch(mockContract.admin, user1, 1000n, metadata);
    expect(result).toEqual({ value: 1 });
    expect(mockContract.balances.get(user1)?.get(1)).toBe(1000n);
    expect(mockContract.metadata.get(1)).toEqual(metadata);
    expect(mockContract.totalSupply).toBe(1000n);
  });

  it("should prevent minting by non-admin", () => {
    const result = mockContract.mintBatch(user1, user2, 1000n, metadata);
    expect(result).toEqual({ error: 100 });
  });

  it("should prevent minting over max supply", () => {
    const result = mockContract.mintBatch(mockContract.admin, user1, 2_000_000_000n, metadata);
    expect(result).toEqual({ error: 103 });
  });

  it("should prevent minting with invalid metadata", () => {
    const invalidMetadata = { ...metadata, origin: "" };
    const result = mockContract.mintBatch(mockContract.admin, user1, 1000n, invalidMetadata);
    expect(result).toEqual({ error: 108 });
  });

  it("should prevent transfer when paused", () => {
    mockContract.setPaused(mockContract.admin, true);
    const result = mockContract.transferBatch(user1, user2, 1, 200n);
    expect(result).toEqual({ error: 104 });
  });

  it("should burn batch tokens", () => {
    mockContract.mintBatch(mockContract.admin, user1, 500n, metadata);
    const result = mockContract.burnBatch(user1, 1, 200n);
    expect(result).toEqual({ value: true });
    expect(mockContract.balances.get(user1)?.get(1)).toBe(300n);
    expect(mockContract.totalSupply).toBe(300n);
  });

  it("should merge batches with same metadata", () => {
    mockContract.mintBatch(mockContract.admin, user1, 500n, metadata);
    mockContract.mintBatch(mockContract.admin, user1, 300n, metadata);
    const result = mockContract.mergeBatches(user1, 1, 2);
    expect(result).toEqual({ value: true });
    expect(mockContract.balances.get(user1)?.get(1)).toBe(800n);
    expect(mockContract.balances.get(user1)?.has(2)).toBe(false);
    expect(mockContract.metadata.has(2)).toBe(false);
  });

  it("should split a batch", () => {
    mockContract.mintBatch(mockContract.admin, user1, 500n, metadata);
    const result = mockContract.splitBatch(user1, 1, 200n);
    expect(result).toEqual({ value: 2 });
    expect(mockContract.balances.get(user1)?.get(1)).toBe(300n);
    expect(mockContract.balances.get(user1)?.get(2)).toBe(200n);
    expect(mockContract.metadata.get(2)).toEqual(metadata);
  });
});