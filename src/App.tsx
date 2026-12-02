import { useCallback, useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import { api, ApiError } from './api'
import { isFinished, pendingMessage, watchOperation } from './operation-watch'
import { formatAmount, isPositive, normalizeDecimal, timeLabel } from './format'
import type {
  Action,
  AssetSymbol,
  FundState,
  Operation,
  Preview,
} from './types'

const symbols: AssetSymbol[] = ['WAVAX', 'BTC.b', 'USDT', 'USDC']
const tabs = [
  ['aave', 'AAVE', 'Вклады'],
  ['swap', 'LFJ', 'Обмен'],
  ['uniswap', 'Uniswap', 'Торговые пары'],
  ['price', 'ORE', 'Цена покупки'],
] as const
type Tab = (typeof tabs)[number][0]
const operationKey = 'free-mine-active-operation'

function rememberedOperation(): string | null {
  try {
    return localStorage.getItem(operationKey)
  } catch {
    return null
  }
}
function rememberOperation(id: string | null) {
  try {
    if (id) localStorage.setItem(operationKey, id)
    else localStorage.removeItem(operationKey)
  } catch {
    /* Storage is optional. */
  }
}

function Coin({ symbol }: { symbol: string }) {
  return (
    <span
      aria-hidden="true"
      className={`coin coin-${symbol.replace('.', '').toLowerCase()}`}
    >
      {symbol === 'BTC.b' ? '₿' : symbol === 'WAVAX' ? 'Λ' : '$'}
    </span>
  )
}

function AssetSelect({
  label,
  value,
  onChange,
  restricted = false,
}: {
  label: string
  value: string
  onChange: (value: AssetSymbol) => void
  restricted?: boolean
}) {
  return (
    <label>
      {label}
      <select
        aria-label={label}
        value={value}
        onChange={(event) => onChange(event.target.value as AssetSymbol)}
      >
        {(restricted ? ['WAVAX', 'BTC.b'] : symbols).map((symbol) => (
          <option key={symbol} value={symbol}>
            {symbol === 'WAVAX' && restricted ? 'AVAX' : symbol}
          </option>
        ))}
      </select>
    </label>
  )
}

function AmountInput({
  amount,
  setAmount,
  all,
  setAll,
  available,
  symbol,
}: {
  amount: string
  setAmount: (value: string) => void
  all: boolean
  setAll: (value: boolean) => void
  available: string
  symbol: string
}) {
  return (
    <div>
      <label>
        Количество
        <div className="amount-input">
          <input
            aria-label="Количество"
            inputMode="decimal"
            placeholder="0"
            value={all ? 'Всё' : amount}
            disabled={all}
            onChange={(event) => setAmount(event.target.value)}
          />
          <button
            type="button"
            className={all ? 'amount-all selected' : 'amount-all'}
            aria-pressed={all}
            onClick={() => setAll(!all)}
          >
            {all ? 'Указать сумму' : 'Всё'}
          </button>
        </div>
      </label>
      <p className="field-hint">
        Доступно: {formatAmount(available, symbol)} {symbol}
      </p>
    </div>
  )
}

function Confirmation({
  preview,
  disabledReason,
  error,
  working,
  onClose,
  onConfirm,
}: {
  preview: Preview
  disabledReason: string | null
  error: string
  working: boolean
  onClose: () => void
  onConfirm: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [now, setNow] = useState(Date.now())
  const expired = new Date(preview.expiresAt).getTime() <= now
  useEffect(() => {
    dialog.current?.showModal()
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <dialog
      ref={dialog}
      aria-labelledby="confirmation-title"
      onCancel={(event) => {
        event.preventDefault()
        if (!working) onClose()
      }}
    >
      <div className="dialog-header">
        <span className="eyebrow">ПРОВЕРЬТЕ ОПЕРАЦИЮ</span>
        <button
          type="button"
          className="icon-button"
          aria-label="Закрыть"
          onClick={onClose}
          disabled={working}
        >
          ×
        </button>
      </div>
      <h2 id="confirmation-title">{preview.title}</h2>
      <dl className="preview-details">
        {preview.details.map((detail, index) => (
          <div key={index}>
            <dt>{detail.label}</dt>
            <dd>{detail.value}</dd>
          </div>
        ))}
      </dl>
      <p className="gas-note">
        Резерв на комиссию: до {formatAmount(preview.estimatedGas, 'AVAX')}{' '}
        AVAX. Фактические расходы покажем после выполнения.
      </p>
      {error && (
        <p className="inline-warning" role="alert">
          {error}
        </p>
      )}
      {expired ? (
        <p className="inline-warning" role="status">
          Расчёт устарел. Закройте это окно и рассчитайте операцию заново.
        </p>
      ) : disabledReason ? (
        <p className="inline-warning">{disabledReason}</p>
      ) : null}
      <div className="dialog-actions">
        <button
          type="button"
          className="secondary"
          onClick={onClose}
          disabled={working}
        >
          Отмена
        </button>
        <button
          type="button"
          className="primary"
          disabled={
            working || expired || !preview.canExecute || !!disabledReason
          }
          onClick={onConfirm}
        >
          {working ? 'Отправляем…' : 'Подтвердить и выполнить'}
        </button>
      </div>
    </dialog>
  )
}

function Result({
  operation,
  paused,
  onDismiss,
}: {
  operation: Operation
  paused: boolean
  onDismiss: () => void
}) {
  const finished = isFinished(operation)
  const running = !finished && !paused
  return (
    <section
      className={`result result-${operation.status}`}
      role="status"
      aria-live="polite"
    >
      <span className={running ? 'spinner' : 'result-icon'} aria-hidden="true">
        {running ? '' : operation.status === 'succeeded' ? '✓' : '!'}
      </span>
      <div>
        <strong>
          {running
            ? 'Выполняем операцию'
            : !finished
              ? 'Ожидаем результат операции'
              : operation.status === 'succeeded'
                ? 'Операция выполнена'
                : 'Операция не завершена'}
        </strong>
        <p>
          {operation.message ||
            (running
              ? 'Разрешения и все необходимые действия выполняются автоматически.'
              : '')}
        </p>
        {finished && (
          <p>
            Потрачено на комиссию:{' '}
            <b>{formatAmount(operation.gasSpent, 'AVAX')} AVAX</b>
          </p>
        )}
      </div>
      {finished && (
        <button
          type="button"
          className="icon-button"
          aria-label="Скрыть результат"
          onClick={onDismiss}
        >
          ×
        </button>
      )}
    </section>
  )
}

function EmptyState({ children }: { children: ReactNode }) {
  return <div className="empty-state">{children}</div>
}

export default function App() {
  const [state, setState] = useState<FundState | null>(null)
  const [loadError, setLoadError] = useState('')
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const refreshInFlight = useRef(false)
  const [tab, setTab] = useState<Tab>('aave')
  const [direction, setDirection] = useState<'supply' | 'withdraw'>('supply')
  const [asset, setAsset] = useState<AssetSymbol>('WAVAX')
  const [to, setTo] = useState<AssetSymbol>('USDC')
  const [amount, setAmount] = useState('')
  const [all, setAll] = useState(false)
  const [pairAsset, setPairAsset] = useState<'WAVAX' | 'BTC.b'>('WAVAX')
  const [minPercent, setMinPercent] = useState('5')
  const [price, setPrice] = useState('')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [calculating, setCalculating] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const submitLock = useRef(false)
  const [operation, setOperation] = useState<Operation | null>(null)
  const [activeId, setActiveId] = useState<string | null>(rememberedOperation)
  const activeIdRef = useRef(activeId)
  const completedIds = useRef(new Set<string>())
  const [watchMode, setWatchMode] = useState<'automatic' | 'paused' | 'manual'>(
    'automatic',
  )
  const [pauseReason, setPauseReason] = useState('')
  const [checking, setChecking] = useState(false)

  const activateOperation = useCallback((id: string, pending = false) => {
    if (activeIdRef.current === id || completedIds.current.has(id)) return
    activeIdRef.current = id
    setActiveId(id)
    rememberOperation(id)
    setWatchMode(pending ? 'paused' : 'automatic')
    setPauseReason(pending ? pendingMessage : '')
  }, [])

  const refresh = useCallback(async () => {
    if (refreshInFlight.current) return
    refreshInFlight.current = true
    setRefreshing(true)
    try {
      const next = await api.state()
      const completed =
        !!next.activeOperationId && completedIds.current.has(next.activeOperationId)
      setState(completed ? { ...next, activeOperationId: null, busy: false } : next)
      setLoadError('')
      if (next.activeOperationId && !completed) {
        activateOperation(next.activeOperationId)
      }
    } catch (error) {
      setLoadError(
        error instanceof Error ? error.message : 'Не удалось обновить данные.',
      )
    } finally {
      refreshInFlight.current = false
      setRefreshing(false)
    }
  }, [activateOperation])

  useEffect(() => {
    void refresh()
    const timer = window.setInterval(() => {
      if (!document.hidden && !activeIdRef.current) void refresh()
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [refresh])

  useEffect(() => {
    if (!activeId || watchMode === 'paused') return
    return watchOperation({
      read: (signal) => api.operation(activeId, signal),
      automatic: watchMode === 'automatic',
      onChecking: setChecking,
      onOperation: (next) => {
        setOperation(next)
        setError('')
        if (isFinished(next)) {
          completedIds.current.add(next.id)
          activeIdRef.current = null
          setActiveId(null)
          rememberOperation(null)
          setPauseReason('')
          void refresh()
        }
      },
      onPause: (message) => {
        setPauseReason(message)
        setWatchMode('paused')
      },
    })
  }, [activeId, watchMode, refresh])

  const locked = calculating || submitting || !!activeId || !!state?.busy
  const selected = state?.assets.find((item) => item.symbol === asset)
  const available =
    (tab === 'aave' && direction === 'withdraw'
      ? selected?.supplied
      : selected?.balance) ?? '0'
  const validAmount = all ? isPositive(available) : isPositive(amount)
  const disabledReason = loadError
    ? 'Сначала обновите данные фонда.'
    : !state?.canTransact
      ? state?.disabledReason ||
        'Доступен только просмотр. Для выполнения нужен ключ владельца.'
      : state.busy && !activeId
        ? 'Другая операция ещё выполняется.'
        : null

  async function calculate(action: Action) {
    if (locked || submitLock.current) return
    setError('')
    setCalculating(true)
    try {
      setPreview(await api.preview(action))
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Не удалось рассчитать операцию.',
      )
    } finally {
      setCalculating(false)
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault()
    if (!state) return
    if (tab === 'aave')
      void calculate({
        kind: direction === 'supply' ? 'aave-supply' : 'aave-withdraw',
        asset,
        amount: all ? 'all' : normalizeDecimal(amount),
      })
    if (tab === 'swap')
      void calculate({
        kind: 'swap',
        from: asset,
        to,
        amount: all ? 'all' : normalizeDecimal(amount),
      })
    if (tab === 'uniswap')
      void calculate({
        kind: 'uniswap-mint',
        asset: pairAsset,
        minPercent: normalizeDecimal(minPercent),
      })
    if (tab === 'price')
      void calculate({ kind: 'entry-price', price: normalizeDecimal(price) })
  }

  async function execute() {
    if (!preview || submitLock.current || disabledReason) return
    submitLock.current = true
    setSubmitting(true)
    setError('')
    try {
      const next = await api.execute(preview.id)
      setOperation(next)
      setPreview(null)
      if (!isFinished(next)) {
        activateOperation(next.id, next.status === 'pending')
      } else {
        completedIds.current.add(next.id)
        void refresh()
      }
    } catch (error) {
      if (error instanceof ApiError && error.outcomeUnknown) {
        // The server uses the preview ID as the operation ID. Recover by reading
        // its result if the execution response was lost; never submit it again.
        setPreview(null)
        setOperation(null)
        activateOperation(preview.id)
        return
      }
      setError(
        error instanceof Error
          ? error.message
          : 'Не удалось выполнить операцию.',
      )
    } finally {
      submitLock.current = false
      setSubmitting(false)
    }
  }

  function selectTab(next: Tab) {
    setTab(next)
    setError('')
    setAll(false)
    setAmount('')
  }
  function quickAave(
    symbol: AssetSymbol,
    nextDirection: 'supply' | 'withdraw',
  ) {
    selectTab('aave')
    setAsset(symbol)
    setDirection(nextDirection)
    document
      .getElementById('actions')
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const invalid =
    !state ||
    locked ||
    !!loadError ||
    ((tab === 'aave' || tab === 'swap') && !validAmount) ||
    (tab === 'swap' && asset === to) ||
    (tab === 'uniswap' && !isPositive(minPercent)) ||
    (tab === 'price' && !isPositive(price))

  return (
    <>
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg viewBox="0 0 32 32">
              <path d="M5 23 16 5l11 18-11 5Z M5 23l11-6 11 6M16 5v12" />
            </svg>
          </span>
          <span>
            Free Mine<span className="brand-subtitle">Управление фондом</span>
          </span>
        </div>
        <span className="local-label">Локальная панель</span>
      </header>
      <main>
        <section className="page-heading">
          <div>
            <p className="eyebrow">АКТИВЫ ПОД КОНТРОЛЕМ</p>
            <h1>Капитал фонда</h1>
            <p className="intro">
              Размещайте активы, управляйте обменами и торговыми парами.
            </p>
          </div>
          <div className="refresh-block">
            <button
              type="button"
              className="secondary refresh-button"
              onClick={() => void refresh()}
              disabled={refreshing}
            >
              <span aria-hidden="true">↻</span>
              {refreshing ? 'Обновляем…' : 'Обновить'}
            </button>
            <span className="updated">
              {state
                ? `Данные на ${timeLabel(state.updatedAt)}`
                : 'Загружаем данные фонда'}
            </span>
          </div>
        </section>

        {state && (
          <div
            className={`access-strip ${state.canTransact ? '' : 'readonly'}`}
          >
            <span>
              <span className="access-indicator" />
              {state.canTransact ? 'Управление доступно' : 'Режим просмотра'}
            </span>
            <p>
              {state.canTransact ? (
                <>
                  На комиссии у оператора:{' '}
                  <strong>
                    {formatAmount(state.operatorBalance, 'AVAX')} AVAX
                  </strong>
                </>
              ) : (
                state.disabledReason ||
                'Расчёты доступны. Для выполнения операций нужен ключ владельца.'
              )}
            </p>
          </div>
        )}
        {loadError && (
          <div className="notice error-notice" role="alert">
            {loadError}
            {state && <span> Показаны последние полученные данные.</span>}
          </div>
        )}
        {error && !preview && (
          <div className="notice error-notice" role="alert">
            {error}
          </div>
        )}
        {operation && (
          <Result
            operation={operation}
            paused={watchMode !== 'automatic' || operation.status === 'pending'}
            onDismiss={() => setOperation(null)}
          />
        )}
        {activeId && !operation && !pauseReason && (
          <div className="notice" role="status">
            Получаем результат выполняющейся операции…
          </div>
        )}
        {activeId && pauseReason && (
          <div className="notice operation-notice" role="status">
            <p>{pauseReason}</p>
            <button
              type="button"
              className="secondary"
              disabled={checking || watchMode === 'manual'}
              onClick={() => setWatchMode('manual')}
            >
              {watchMode === 'manual' ? 'Проверяем…' : 'Проверить результат'}
            </button>
          </div>
        )}

        <section aria-label="Активы фонда" className="asset-grid">
          {symbols.map((symbol) => {
            const item = state?.assets.find((value) => value.symbol === symbol)
            return (
              <article className="asset-card" key={symbol}>
                <div className="asset-heading">
                  <Coin symbol={symbol} />
                  <h2>{symbol}</h2>
                  <span className="asset-network">Avalanche</span>
                </div>
                <p className="balance-caption">В фонде</p>
                <p className="asset-balance">
                  {item ? formatAmount(item.balance, symbol) : '—'}
                </p>
                <div className="supplied-line">
                  <span>В AAVE</span>
                  <strong>
                    {item ? formatAmount(item.supplied, symbol) : '—'}
                  </strong>
                </div>
                <div className="asset-actions">
                  <button
                    disabled={!state || locked}
                    onClick={() => quickAave(symbol, 'supply')}
                  >
                    Внести
                  </button>
                  <button
                    disabled={!state || locked}
                    onClick={() => quickAave(symbol, 'withdraw')}
                  >
                    Вывести
                  </button>
                </div>
              </article>
            )
          })}
        </section>

        <div className="workspace">
          <section
            id="actions"
            className="panel action-panel"
            aria-labelledby="actions-heading"
          >
            <div className="panel-heading">
              <div>
                <p className="eyebrow">ОПЕРАЦИИ</p>
                <h2 id="actions-heading">Управление активами</h2>
              </div>
            </div>
            <div className="tabs" role="tablist" aria-label="Вид операции">
              {tabs.map(([id, name, subtitle]) => (
                <button
                  key={id}
                  id={`tab-${id}`}
                  role="tab"
                  aria-selected={tab === id}
                  aria-controls={`panel-${id}`}
                  className={tab === id ? 'tab active' : 'tab'}
                  onClick={() => selectTab(id)}
                  disabled={locked}
                >
                  <strong>{name}</strong>
                  <span>{subtitle}</span>
                </button>
              ))}
            </div>
            <form
              onSubmit={onSubmit}
              role="tabpanel"
              id={`panel-${tab}`}
              aria-labelledby={`tab-${tab}`}
            >
              <fieldset disabled={locked || !state}>
                {tab === 'aave' && (
                  <>
                    <div className="segmented" aria-label="Действие со вкладом">
                      <button
                        type="button"
                        className={direction === 'supply' ? 'active' : ''}
                        aria-pressed={direction === 'supply'}
                        onClick={() => setDirection('supply')}
                      >
                        Внести в AAVE
                      </button>
                      <button
                        type="button"
                        className={direction === 'withdraw' ? 'active' : ''}
                        aria-pressed={direction === 'withdraw'}
                        onClick={() => setDirection('withdraw')}
                      >
                        Вывести из AAVE
                      </button>
                    </div>
                    <AssetSelect
                      label="Актив"
                      value={asset}
                      onChange={setAsset}
                    />
                    <AmountInput
                      amount={amount}
                      setAmount={setAmount}
                      all={all}
                      setAll={setAll}
                      available={available}
                      symbol={asset}
                    />
                    <p className="form-note">
                      {direction === 'supply'
                        ? 'Активы будут размещены во вкладе фонда. Разрешения выдаются автоматически.'
                        : 'Активы вернутся из вклада на баланс фонда.'}
                    </p>
                  </>
                )}
                {tab === 'swap' && (
                  <>
                    <div className="field-row">
                      <AssetSelect
                        label="Отдаёте"
                        value={asset}
                        onChange={setAsset}
                      />
                      <AssetSelect
                        label="Получаете"
                        value={to}
                        onChange={setTo}
                      />
                    </div>
                    <AmountInput
                      amount={amount}
                      setAmount={setAmount}
                      all={all}
                      setAll={setAll}
                      available={available}
                      symbol={asset}
                    />
                    {asset === to && (
                      <p className="inline-warning">Выберите разные активы.</p>
                    )}
                    <p className="form-note">
                      Подберём маршрут обмена LFJ и покажем ожидаемую сумму
                      получения перед выполнением.
                    </p>
                  </>
                )}
                {tab === 'uniswap' && (
                  <>
                    <div className="field-row">
                      <AssetSelect
                        label="Первый актив"
                        value={pairAsset}
                        onChange={(value) =>
                          setPairAsset(value as 'WAVAX' | 'BTC.b')
                        }
                        restricted
                      />
                      <label>
                        Второй актив
                        <div className="fixed-field">
                          <Coin symbol="USDC" />
                          USDC
                        </div>
                      </label>
                    </div>
                    <label>
                      Минимальное изменение цены, %
                      <input
                        aria-label="Минимальное изменение цены, %"
                        inputMode="decimal"
                        placeholder="5"
                        value={minPercent}
                        onChange={(event) => setMinPercent(event.target.value)}
                      />
                    </label>
                    <p className="form-note">
                      В пару войдёт не менее 98% свободного остатка обоих
                      активов. Границы диапазона будут не ближе заданного
                      процента от текущей цены.
                    </p>
                  </>
                )}
                {tab === 'price' && (
                  <>
                    <div className="current-price">
                      <span>Текущая цена покупки ORE</span>
                      <strong>
                        {state ? formatAmount(state.entryPrice, 'USD') : '—'}{' '}
                        <small>$</small>
                      </strong>
                    </div>
                    <label>
                      Новая цена, $
                      <input
                        aria-label="Новая цена, $"
                        inputMode="decimal"
                        placeholder="0"
                        value={price}
                        onChange={(event) => setPrice(event.target.value)}
                      />
                    </label>
                    <p className="form-note">
                      Эта цена применяется к новым покупкам ORE в фонде.
                      Изменение возможно раз в 7 дней, не более чем на 4%.
                    </p>
                    {state?.entryPriceMin && state.entryPriceMax && (
                      <p className="field-hint">
                        Допустимый диапазон: $
                        {formatAmount(state.entryPriceMin, 'USD')} — $
                        {formatAmount(state.entryPriceMax, 'USD')}.
                      </p>
                    )}
                    {state?.priceUpdateAvailableAt &&
                      new Date(state.priceUpdateAvailableAt).getTime() >
                        Date.now() && (
                        <p className="inline-warning">
                          Следующее изменение доступно{' '}
                          {new Date(
                            state.priceUpdateAvailableAt,
                          ).toLocaleString('ru-RU', {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                          .
                        </p>
                      )}
                  </>
                )}
                <button
                  type="submit"
                  className="primary calculate-button"
                  disabled={invalid}
                >
                  {calculating
                    ? 'Рассчитываем…'
                    : tab === 'swap'
                      ? 'Рассчитать обмен'
                      : tab === 'uniswap'
                        ? 'Рассчитать диапазон'
                        : tab === 'price'
                          ? 'Проверить новую цену'
                          : 'Рассчитать операцию'}
                </button>
              </fieldset>
            </form>
          </section>

          <aside
            className="panel positions-panel"
            aria-labelledby="positions-heading"
          >
            <div className="panel-heading">
              <div>
                <p className="eyebrow">UNISWAP V3 · 0,05%</p>
                <h2 id="positions-heading">Торговые пары</h2>
              </div>
              <span className="count-badge">
                {state?.positions.length ?? '—'}
              </span>
            </div>
            {!state ? (
              <EmptyState>Загружаем торговые пары…</EmptyState>
            ) : state.positions.length === 0 ? (
              <EmptyState>
                <span className="empty-symbol" aria-hidden="true">
                  ◇
                </span>
                <h3>Активных пар пока нет</h3>
                <p>
                  Создайте пару AVAX/USDC или BTC.b/USDC, выбрав диапазон цены.
                </p>
              </EmptyState>
            ) : (
              <div className="position-list">
                {state.positions.map((position) => (
                  <article className="position-card" key={position.id}>
                    <div className="position-heading">
                      <h3>
                        {position.asset === 'WAVAX' ? 'AVAX' : position.asset} /
                        USDC
                      </h3>
                      <span
                        className={
                          position.inRange
                            ? 'range-badge'
                            : 'range-badge outside'
                        }
                      >
                        {position.inRange ? 'В диапазоне' : 'Вне диапазона'}
                      </span>
                    </div>
                    <p className="balance-caption">Диапазон цены</p>
                    <p className="position-range">
                      ${formatAmount(position.lowerPrice, 'USD')} <span>—</span>{' '}
                      ${formatAmount(position.upperPrice, 'USD')}
                    </p>
                    <button
                      className="secondary full-width"
                      disabled={locked || !!loadError}
                      onClick={() =>
                        void calculate({
                          kind: 'uniswap-exit',
                          positionId: position.id,
                        })
                      }
                    >
                      Вывести полностью
                    </button>
                  </article>
                ))}
              </div>
            )}
            <p className="positions-footnote">
              При полном выводе активы и накопленные комиссии возвращаются в
              фонд.
            </p>
          </aside>
        </div>
        <footer>
          <span>Free Mine</span>
          <p>Одно подтверждение — все действия выполняются автоматически.</p>
        </footer>
      </main>
      {preview && (
        <Confirmation
          preview={preview}
          disabledReason={disabledReason}
          error={error}
          working={submitting}
          onClose={() => setPreview(null)}
          onConfirm={() => void execute()}
        />
      )}
    </>
  )
}
