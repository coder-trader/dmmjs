import { EventEmitter } from 'events'
import { BaseExchange } from '../exchange-connection/base-exchange'
import { RedisOrderBookManager } from '../redis/redis-client'
import { Order, OrderRequest, OrderSide, OrderType, OrderBook } from '../types/orders'

export interface MarketMakerConfig {
  symbol: string
  baseSpread: number
  maxSpread: number
  minSpread: number
  orderSize: number
  maxPosition: number
  volatilityMultiplier: number
  refreshInterval: number
  priceUpdateThreshold: number
}

export class MarketMakerStrategy extends EventEmitter {
  private exchange: BaseExchange
  private redis: RedisOrderBookManager
  private config: MarketMakerConfig
  private lastOrderBookUpdate = 0
  private isRunning = false
  private refreshTimer: NodeJS.Timeout | null = null

  // TypeScript declarations for EventEmitter methods
  declare emit: (event: string | symbol, ...args: any[]) => boolean
  declare on: (event: string | symbol, listener: (...args: any[]) => void) => this
  declare once: (event: string | symbol, listener: (...args: any[]) => void) => this
  declare off: (event: string | symbol, listener: (...args: any[]) => void) => this

  constructor(
    exchange: BaseExchange,
    redis: RedisOrderBookManager,
    config: MarketMakerConfig
  ) {
    super()
    this.exchange = exchange
    this.redis = redis
    this.config = config

    this.setupEventListeners()
  }

  async start(): Promise<void> {
    if (this.isRunning) {
      console.log('Market maker strategy is already running')
      return
    }

    console.log(`Starting market maker strategy for ${this.config.symbol}`)
    this.isRunning = true

    await this.recoverState()
    await this.exchange.subscribeToOrderBook(this.config.symbol)
    
    this.refreshTimer = setInterval(() => {
      this.refreshOrders()
    }, this.config.refreshInterval)

    this.emit('started')
  }

  async stop(): Promise<void> {
    if (!this.isRunning) {
      return
    }

    console.log('Stopping market maker strategy')
    this.isRunning = false

    if (this.refreshTimer) {
      clearInterval(this.refreshTimer)
      this.refreshTimer = null
    }

    await this.cancelAllOrders()
    await this.exchange.unsubscribeFromOrderBook(this.config.symbol)

    this.emit('stopped')
  }

  private setupEventListeners(): void {
    this.exchange.on('orderbook', (orderBook: OrderBook) => {
      if (orderBook.symbol === this.config.symbol) {
        this.handleOrderBookUpdate(orderBook).catch(error => {
          console.error('Error handling order book update:', error)
        })
      }
    })

    this.exchange.on('order', (order: Order) => {
      this.handleOrderUpdate(order).catch(error => {
        console.error('Error handling order update:', error)
      })
    })

    this.redis.subscribeToOrderBook(this.config.symbol, (orderBook: OrderBook) => {
      this.handleOrderBookUpdate(orderBook).catch(error => {
        console.error('Error handling order book update:', error)
      })
    })
  }

  private async handleOrderBookUpdate(orderBook: OrderBook): Promise<void> {
    if (!this.isRunning) return

    this.lastOrderBookUpdate = Date.now()
    await this.redis.storeOrderBook(orderBook)

    const midPrice = this.calculateMidPrice(orderBook)
    if (midPrice) {
      await this.redis.storePricePoint(this.config.symbol, midPrice)
    }

    if (await this.shouldUpdateOrders(orderBook)) {
      await this.updateOrders(orderBook)
    }
  }

  private async handleOrderUpdate(order: Order): Promise<void> {
    if (order.symbol !== this.config.symbol) return

    console.log(`Order update: ${order.id} - ${order.status}`)

    if (order.status === 'FILLED' || order.status === 'PARTIALLY_FILLED') {
      await this.updatePosition(order)
    }

    if (order.status === 'FILLED' || order.status === 'CANCELED') {
      await this.redis.removeActiveOrder(this.config.symbol, order.id)
    } else {
      await this.redis.storeActiveOrder(this.config.symbol, order)
    }

    this.emit('orderUpdate', order)
  }

  private async updateOrders(orderBook: OrderBook): Promise<void> {
    if (!this.isRunning) return

    try {
      await this.cancelAllOrders()
      
      const midPrice = this.calculateMidPrice(orderBook)
      if (!midPrice) {
        console.log('Unable to calculate mid price, skipping order update')
        return
      }

      const volatility = await this.redis.calculateVolatility(this.config.symbol)
      const spread = this.calculateSpread(volatility || 0)
      const currentPosition = await this.redis.getPosition(this.config.symbol)

      if (Math.abs(currentPosition) >= this.config.maxPosition) {
        console.log(`Position limit reached: ${currentPosition}`)
        return
      }

      const bidPrice = midPrice - (spread / 2)
      const askPrice = midPrice + (spread / 2)

      const orders: OrderRequest[] = []

      if (currentPosition < this.config.maxPosition) {
        orders.push({
          symbol: this.config.symbol,
          side: OrderSide.BUY,
          type: OrderType.LIMIT,
          quantity: this.config.orderSize,
          price: bidPrice,
          clientOrderId: `mm_buy_${Date.now()}`
        })
      }

      if (currentPosition > -this.config.maxPosition) {
        orders.push({
          symbol: this.config.symbol,
          side: OrderSide.SELL,
          type: OrderType.LIMIT,
          quantity: this.config.orderSize,
          price: askPrice,
          clientOrderId: `mm_sell_${Date.now()}`
        })
      }

      for (const orderRequest of orders) {
        try {
          const order = await this.exchange.placeOrder(orderRequest)
          await this.redis.storeActiveOrder(this.config.symbol, order)
          console.log(`Placed ${order.side} order at ${order.price} for ${order.quantity}`)
        } catch (error) {
          console.error('Error placing order:', error)
        }
      }

    } catch (error) {
      console.error('Error updating orders:', error)
    }
  }

  private calculateSpread(volatility: number): number {
    const dynamicSpread = this.config.baseSpread + (volatility * this.config.volatilityMultiplier)
    return Math.min(Math.max(dynamicSpread, this.config.minSpread), this.config.maxSpread)
  }

  private calculateMidPrice(orderBook: OrderBook): number | null {
    if (orderBook.bids.length === 0 || orderBook.asks.length === 0) {
      return null
    }

    const bestBid = orderBook.bids[0].price
    const bestAsk = orderBook.asks[0].price

    return (bestBid + bestAsk) / 2
  }

  private async shouldUpdateOrders(orderBook: OrderBook): Promise<boolean> {
    const activeOrders = await this.redis.getActiveOrders(this.config.symbol)
    if (activeOrders.length === 0) {
      return true
    }

    const midPrice = this.calculateMidPrice(orderBook)
    if (!midPrice) {
      return false
    }

    for (const order of activeOrders) {
      if (!order.price) continue

      const priceDiff = Math.abs(order.price - midPrice) / midPrice
      if (priceDiff > this.config.priceUpdateThreshold) {
        return true
      }
    }

    return false
  }

  private async cancelAllOrders(): Promise<void> {
    const activeOrders = await this.redis.getActiveOrders(this.config.symbol)
    const cancelPromises = activeOrders.map(order =>
      this.exchange.cancelOrder({
        orderId: order.id,
        symbol: order.symbol
      }).catch(error => {
        console.error(`Error canceling order ${order.id}:`, error)
      })
    )

    await Promise.all(cancelPromises)
    await this.redis.clearActiveOrders(this.config.symbol)
  }

  private async updatePosition(order: Order): Promise<void> {
    const quantity = order.quantity
    const positionChange = order.side === OrderSide.BUY ? quantity : -quantity
    
    const newPosition = await this.redis.updatePosition(this.config.symbol, positionChange)

    console.log(`Position updated: ${newPosition}`)
    this.emit('positionUpdate', newPosition)
  }

  private async refreshOrders(): Promise<void> {
    if (!this.isRunning) return

    const timeSinceLastUpdate = Date.now() - this.lastOrderBookUpdate
    if (timeSinceLastUpdate > 30000) {
      console.log('No order book updates received, refreshing orders')
      const orderBook = await this.redis.getOrderBook(this.config.symbol)
      if (orderBook) {
        await this.updateOrders(orderBook)
      }
    }
  }

  async getCurrentPosition(): Promise<number> {
    return await this.redis.getPosition(this.config.symbol)
  }

  async getActiveOrders(): Promise<Order[]> {
    return await this.redis.getActiveOrders(this.config.symbol)
  }

  getConfig(): MarketMakerConfig {
    return { ...this.config }
  }

  updateConfig(newConfig: Partial<MarketMakerConfig>): void {
    this.config = { ...this.config, ...newConfig }
    this.emit('configUpdate', this.config)
  }

  private async recoverState(): Promise<void> {
    try {
      console.log('Recovering strategy state from Redis...')
      
      const activeOrders = await this.redis.getActiveOrders(this.config.symbol)
      const currentPosition = await this.redis.getPosition(this.config.symbol)
      
      console.log(`Recovered ${activeOrders.length} active orders`)
      console.log(`Recovered position: ${currentPosition}`)
      
      for (const order of activeOrders) {
        console.log(`Active order: ${order.id} - ${order.side} ${order.quantity} at ${order.price}`)
      }
      
      if (activeOrders.length > 0) {
        console.log('Warning: Found existing orders. Consider manual review before starting.')
      }
      
    } catch (error) {
      console.error('Error recovering state:', error)
      console.log('Starting with clean state')
      await this.redis.clearActiveOrders(this.config.symbol)
      await this.redis.storePosition(this.config.symbol, 0)
    }
  }
}