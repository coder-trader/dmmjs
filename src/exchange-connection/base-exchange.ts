import { EventEmitter } from 'events'
import { Order, OrderRequest, CancelOrderRequest, OrderBook } from '../types/orders'

export interface ExchangeEvents {
  'orderbook': (orderBook: OrderBook) => void
  'order': (order: Order) => void
  'connected': () => void
  'disconnected': () => void
  'error': (error: Error) => void
}

export abstract class BaseExchange extends EventEmitter {
  protected isConnected = false
  protected apiKey: string
  protected secretKey: string

  constructor(apiKey: string, secretKey: string) {
    super()
    this.apiKey = apiKey
    this.secretKey = secretKey
  }

  // TypeScript declarations for EventEmitter methods
  declare emit: <K extends keyof ExchangeEvents>(
    event: K,
    ...args: Parameters<ExchangeEvents[K]>
  ) => boolean

  declare on: <K extends keyof ExchangeEvents>(
    event: K,
    listener: ExchangeEvents[K]
  ) => this

  declare once: <K extends keyof ExchangeEvents>(
    event: K,
    listener: ExchangeEvents[K]
  ) => this

  declare off: <K extends keyof ExchangeEvents>(
    event: K,
    listener: ExchangeEvents[K]
  ) => this

  abstract connect(): Promise<void>
  abstract disconnect(): Promise<void>
  abstract subscribeToOrderBook(symbol: string): Promise<void>
  abstract unsubscribeFromOrderBook(symbol: string): Promise<void>
  abstract placeOrder(orderRequest: OrderRequest): Promise<Order>
  abstract cancelOrder(cancelRequest: CancelOrderRequest): Promise<boolean>
  abstract getBalance(): Promise<Record<string, number>>

  isExchangeConnected(): boolean {
    return this.isConnected
  }

  protected emitOrderBook(orderBook: OrderBook): void {
    this.emit('orderbook', orderBook)
  }

  protected emitOrder(order: Order): void {
    this.emit('order', order)
  }

  protected emitError(error: Error): void {
    this.emit('error', error)
  }

  protected emitConnected(): void {
    this.isConnected = true
    this.emit('connected')
  }

  protected emitDisconnected(): void {
    this.isConnected = false
    this.emit('disconnected')
  }
}