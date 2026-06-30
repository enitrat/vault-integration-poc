/**
 * Minimal ABIs — ONLY the functions and events the deposit / withdraw
 * lifecycle actually touches. Trimmed from the full contract ABIs so the
 * surface a partner has to understand stays small.
 *
 * `externalEuint64` (the encrypted amount) is `bytes32` on the wire — it is a
 * handle that points at a ciphertext held by the FHE coprocessor. `inputProof`
 * is the zero-knowledge proof that the ciphertext was formed by the authorised
 * user for the authorised contract. Both come out of `sdk.encrypt()`.
 */
import type { Abi } from "viem"

/**
 * ERC-7984 confidential token wrapper (cUSDC, csteakcUSDC).
 * Same interface for the asset wrapper and the share wrapper.
 */
export const confidentialWrapperAbi = [
  // --- shield: pull plain ERC-20 in, mint confidential balance (no client encryption) ---
  {
    type: "function",
    name: "wrap",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "amount", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bytes32" }],
  },
  // --- the core deposit/redeem call: push an encrypted amount to a contract that reacts to it ---
  {
    type: "function",
    name: "confidentialTransferAndCall",
    stateMutability: "nonpayable",
    inputs: [
      { name: "to", type: "address" },
      { name: "encryptedAmount", type: "bytes32" }, // externalEuint64 handle
      { name: "inputProof", type: "bytes" },
      { name: "data", type: "bytes" },
    ],
    outputs: [{ name: "transferred", type: "bytes32" }],
  },
  // --- unshield, step 1: burn confidential balance, open an async public decryption ---
  {
    type: "function",
    name: "unwrap",
    stateMutability: "nonpayable",
    inputs: [
      { name: "from", type: "address" },
      { name: "to", type: "address" },
      { name: "encryptedAmount", type: "bytes32" }, // externalEuint64 handle
      { name: "inputProof", type: "bytes" },
    ],
    outputs: [{ name: "", type: "bytes32" }],
  },
  // --- unshield, step 2: settle with the decrypted cleartext + its proof ---
  {
    type: "function",
    name: "finalizeUnwrap",
    stateMutability: "nonpayable",
    inputs: [
      { name: "unwrapRequestId", type: "bytes32" },
      { name: "unwrapAmountCleartext", type: "uint64" },
      { name: "decryptionProof", type: "bytes" },
    ],
    outputs: [],
  },
  {
    type: "function",
    name: "confidentialBalanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "bytes32" }], // euint64 handle — decrypt to read it
  },
  {
    type: "event",
    name: "UnwrapRequested",
    inputs: [
      { name: "receiver", type: "address", indexed: true },
      { name: "unwrapRequestId", type: "bytes32", indexed: true },
      { name: "amount", type: "bytes32", indexed: false },
    ],
  },
  {
    type: "event",
    name: "Wrap",
    inputs: [
      { name: "to", type: "address", indexed: true },
      { name: "roundedAmount", type: "uint256", indexed: false },
      { name: "encryptedWrappedAmount", type: "bytes32", indexed: false },
    ],
  },
] as const satisfies Abi

/**
 * Deposit / Redeem batcher. The user only ever calls `claim`; everything else
 * here is read-only state used to know when a batch has settled.
 *
 * Batch lifecycle: users push encrypted amounts in via
 * `confidentialTransferAndCall` (accumulate) → after `minBatchAge` anyone can
 * `dispatchBatch()` → an operator finalises it with the decrypted total →
 * users `claim` their proportional output.
 */
export const batcherAbi = [
  {
    type: "function",
    name: "claim",
    stateMutability: "nonpayable",
    inputs: [
      { name: "batchId", type: "uint256" },
      { name: "account", type: "address" },
    ],
    outputs: [{ name: "", type: "bytes32" }], // euint64 handle of what you received
  },
  {
    type: "function",
    name: "currentBatchId",
    stateMutability: "view",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "batchState",
    stateMutability: "view",
    inputs: [{ name: "batchId", type: "uint256" }],
    outputs: [{ name: "", type: "uint8" }], // 0=Open 1=Dispatched 2=Finalized (see README)
  },
  {
    type: "function",
    name: "deposits",
    stateMutability: "view",
    inputs: [
      { name: "batchId", type: "uint256" },
      { name: "account", type: "address" },
    ],
    outputs: [{ name: "", type: "bytes32" }], // your encrypted position in that batch
  },
  {
    type: "event",
    name: "Joined",
    inputs: [
      { name: "batchId", type: "uint256", indexed: true },
      { name: "account", type: "address", indexed: true },
      { name: "amount", type: "bytes32", indexed: false },
    ],
  },
  {
    type: "event",
    name: "Claimed",
    inputs: [
      { name: "batchId", type: "uint256", indexed: true },
      { name: "account", type: "address", indexed: true },
      { name: "amount", type: "bytes32", indexed: false },
    ],
  },
  {
    type: "event",
    name: "BatchFinalized",
    inputs: [
      { name: "batchId", type: "uint256", indexed: true },
      { name: "exchangeRate", type: "uint64", indexed: false },
    ],
  },
] as const satisfies Abi

export const erc20Abi = [
  {
    type: "function",
    name: "allowance",
    stateMutability: "view",
    inputs: [
      { name: "owner", type: "address" },
      { name: "spender", type: "address" },
    ],
    outputs: [{ name: "", type: "uint256" }],
  },
  {
    type: "function",
    name: "approve",
    stateMutability: "nonpayable",
    inputs: [
      { name: "spender", type: "address" },
      { name: "value", type: "uint256" },
    ],
    outputs: [{ name: "", type: "bool" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const satisfies Abi

export const erc4626Abi = [
  {
    type: "function",
    name: "redeem",
    stateMutability: "nonpayable",
    inputs: [
      { name: "shares", type: "uint256" },
      { name: "receiver", type: "address" },
      { name: "owner", type: "address" },
    ],
    outputs: [{ name: "assets", type: "uint256" }],
  },
  {
    type: "function",
    name: "balanceOf",
    stateMutability: "view",
    inputs: [{ name: "account", type: "address" }],
    outputs: [{ name: "", type: "uint256" }],
  },
] as const satisfies Abi
