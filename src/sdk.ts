import {
  createPublicClient,
  createWalletClient,
  http,
  type PublicClient,
  type WalletClient,
  type Account,
} from "viem"
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts"
import { ZamaSDK, memoryStorage, type FheChain } from "@zama-fhe/sdk"
import { createConfig } from "@zama-fhe/sdk/viem"
// `node()` runs the FHE WASM in node:worker_threads — the right transport for
// Bun / Node. In a browser you would import `web` from "@zama-fhe/sdk/web".
import { node } from "@zama-fhe/sdk/node"
import { NETWORKS, type NetworkName } from "./networks.ts"

export interface Runtime {
  network: NetworkName
  sdk: ZamaSDK
  account: Account
  publicClient: PublicClient
  walletClient: WalletClient
  canBroadcast: boolean
}

/**
 * Wire the Zama SDK to viem clients for the chosen network.
 *
 * The shape mirrors what a React app does with `@zama-fhe/react-sdk`, minus the
 * React provider: build a per-chain `FheChain` (start from the SDK preset, then
 * override the RPC + relayer), hand it viem's public/wallet clients, and
 * construct one `ZamaSDK`. From there `sdk.encrypt(...)` and
 * `sdk.decryption.*` are the only FHE entry points you need.
 *
 * Encryption needs only the user ADDRESS (the input proof is bound to it), not
 * a wallet signature — so if no PRIVATE_KEY is set we derive a throwaway
 * account and encryption still works; you just cannot broadcast.
 */
export function createRuntime(network: NetworkName): Runtime {
  const deployment = NETWORKS[network]

  const rpcUrl = process.env.RPC_URL ?? deployment.viemChain.rpcUrls.default.http[0]!

  const fheChain: FheChain = {
    ...deployment.fhePreset,
    network: rpcUrl,
    relayerUrl: process.env.RELAYER_URL || deployment.fhePreset.relayerUrl,
    ...(process.env.RELAYER_API_KEY
      ? { auth: { __type: "ApiKeyHeader", value: process.env.RELAYER_API_KEY } }
      : {}),
  }

  const privateKey = process.env.PRIVATE_KEY as `0x${string}` | undefined
  const canBroadcast = Boolean(privateKey)
  const account = privateKeyToAccount(privateKey ?? generatePrivateKey())

  const publicClient = createPublicClient({
    chain: deployment.viemChain,
    transport: http(rpcUrl),
  })
  const walletClient = createWalletClient({
    account,
    chain: deployment.viemChain,
    transport: http(rpcUrl),
  })

  const config = createConfig({
    chains: [fheChain],
    relayers: { [fheChain.id]: node() },
    publicClient,
    walletClient,
    // In-memory credential store. A browser app would use `indexedDBStorage`
    // so the decryption permit/keypair survive reloads.
    storage: memoryStorage,
  })

  return {
    network,
    sdk: new ZamaSDK(config),
    account,
    publicClient,
    walletClient,
    canBroadcast,
  }
}
