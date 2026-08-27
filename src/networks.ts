import { mainnet as viemMainnet, sepolia as viemSepolia } from "viem/chains"
import {
  mainnet as zamaMainnet,
  sepolia as zamaSepolia,
  type FheChain,
} from "@zama-fhe/sdk"
import type { Address, Chain } from "viem"

/**
 * Everything address-related, for both networks, in one place.
 *
 * There is ONE confidential Morpho vault wired today — "Steakhouse Confidential
 * Prime USDC". The same product is deployed on Sepolia (for testing) and
 * Mainnet (for real). Pick the network with `--network` / the NETWORK env var.
 *
 * The FHE *system* contracts (ACL, KMS, input verifier, decryption oracle...)
 * are NOT listed here on purpose: they live inside the `@zama-fhe/sdk` chain
 * presets (`zamaMainnet` / `zamaSepolia`) and are wired automatically when we
 * build the SDK. See README "Zama system contracts" if you need the raw values.
 */
export type NetworkName = "sepolia" | "mainnet"

export interface VaultDeployment {
  chainId: number
  viemChain: Chain
  /** Zama SDK chain preset — carries every FHE system-contract address. */
  fhePreset: FheChain

  usdc: Address
  /**
   * Confidential wrapper of the underlying (cUSDC). This is the ERC-7984 token
   * you hold privately and the contract you ENCRYPT deposit amounts against.
   */
  confidentialAsset: Address
  /**
   * Confidential wrapper of the vault SHARE token (csteakcUSDC). You receive
   * these when a deposit batch settles, and you ENCRYPT against this contract
   * when redeeming.
   */
  confidentialShare: Address
  /** The underlying ERC-4626 Morpho vault / clear share token. */
  morphoVault: Address
  /** Batcher that aggregates confidential deposits and mints shares. */
  depositBatcher: Address
  /** Batcher that aggregates confidential redeems and returns cUSDC. */
  redeemBatcher: Address
}

export const NETWORKS: Record<NetworkName, VaultDeployment> = {
  sepolia: {
    chainId: 11155111,
    viemChain: viemSepolia,
    fhePreset: zamaSepolia,
    usdc: "0x9b5Cd13b8eFbB58Dc25A05CF411D8056058aDFfF",
    confidentialAsset: "0x7c5BF43B851c1dff1a4feE8dB225b87f2C223639",
    confidentialShare: "0x7E93d5c150A2178B1fCde0278582Acf59478eA5f",
    morphoVault: "0x6AB54988261AEC573a2CA13cF802d3B1114f864C",
    depositBatcher: "0x48758559c14d4d92b4C74A99660B6a8dbe85F53b",
    redeemBatcher: "0xe94E9afdDd43a19C2914739e9279cb6Fe287BEb0",
  },

  mainnet: {
    chainId: 1,
    viemChain: viemMainnet,
    fhePreset: zamaMainnet,
    usdc: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    confidentialAsset: "0xe978F22157048E5DB8E5d07971376e86671672B2",
    confidentialShare: "0x66Bf74E96900D1a19c7070D939D124f2F565C458",
    morphoVault: "0xbEEF00A59B577423653A1526c7009bdE103F542B",
    depositBatcher: "0x324EA89FD3784036673BfE6Ffee2334A088F40Cc",
    redeemBatcher: "0x96Cd3Faa7483783Ac2Eb715f6333361500F1eec9",
  },
}

export function resolveNetwork(name: string | undefined): NetworkName {
  if (name === "mainnet" || name === "sepolia") return name
  if (name === undefined || name === "") return "sepolia"
  throw new Error(`Unknown network "${name}". Use "sepolia" or "mainnet".`)
}
