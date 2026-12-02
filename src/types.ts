export type AssetSymbol = 'WAVAX' | 'BTC.b' | 'USDT' | 'USDC'
export interface Asset {
  symbol: AssetSymbol
  decimals: number
  balance: string
  supplied: string
}
export interface Position {
  id: string
  asset: 'WAVAX' | 'BTC.b'
  lowerPrice: string
  upperPrice: string
  inRange: boolean
}
export interface FundState {
  updatedAt: string
  canTransact: boolean
  disabledReason: string | null
  operatorBalance: string
  entryPrice: string
  priceUpdateAvailableAt?: string
  entryPriceMin?: string
  entryPriceMax?: string
  assets: Asset[]
  positions: Position[]
  busy: boolean
  activeOperationId?: string | null
}
export type Action =
  | {
      kind: 'aave-supply' | 'aave-withdraw'
      asset: AssetSymbol
      amount: string
    }
  | { kind: 'swap'; from: AssetSymbol; to: AssetSymbol; amount: string }
  | { kind: 'uniswap-mint'; asset: 'WAVAX' | 'BTC.b'; minPercent: string }
  | { kind: 'uniswap-exit'; positionId: string }
  | { kind: 'entry-price'; price: string }
export interface Preview {
  id: string
  expiresAt: string
  title: string
  details: { label: string; value: string }[]
  estimatedGas: string
  canExecute: boolean
}
export interface Operation {
  id: string
  status: 'running' | 'pending' | 'succeeded' | 'failed'
  message: string
  gasSpent: string
  transactions: string[]
  actionHash?: string
  startedAt?: string
  updatedAt?: string
  phase?: 'checking' | 'approving' | 'submitting' | 'confirming' | 'complete'
}
