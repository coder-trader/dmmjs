import Redis from 'ioredis'
import { OrderBook, Order } from '../types/orders'

export class RedisOrderBookManager {
  private redis: Redis
  private subscriber: Redis

  constructor(redisUrl: string = 'redis://localhost:6379') {
    this.redis = new Redis(redisUrl)
    this.subscriber = new Redis(redisUrl)
  }

  async connect(): Promise<void> {
    try {
      await this.redis.ping()
      console.log('Connected to Redis')
    } catch (error) {
      console.error('Failed to connect to Redis:', error)
      throw error
    }
  }

  async disconnect(): Promise<void> {
    await this.redis.quit()
    await this.subscriber.quit()
  }

  async storeOrderBook(orderBook: OrderBook): Promise<void> {
    const key = `orderbook:${orderBook.symbol}`
    const data = JSON.stringify(orderBook)
    
    await this.redis.setex(key, 60, data)
    await this.redis.publish(`orderbook:${orderBook.symbol}`, data)
  }

  async getOrderBook(symbol: string): Promise<OrderBook | null> {
    const key = `orderbook:${symbol}`
    const data = await this.redis.get(key)
    
    if (!data) {
      return null
    }

    try {
      return JSON.parse(data) as OrderBook
    } catch (error) {
      console.error('Error parsing order book data:', error)
      return null
    }
  }

  async subscribeToOrderBook(symbol: string, callback: (orderBook: OrderBook) => void): Promise<void> {
    const channel = `orderbook:${symbol}`
    
    this.subscriber.subscribe(channel)
    this.subscriber.on('message', (receivedChannel, message) => {
      if (receivedChannel === channel) {
        try {
          const orderBook = JSON.parse(message) as OrderBook
          callback(orderBook)
        } catch (error) {
          console.error('Error parsing order book message:', error)
        }
      }
    })
  }

  async unsubscribeFromOrderBook(symbol: string): Promise<void> {
    const channel = `orderbook:${symbol}`
    await this.subscriber.unsubscribe(channel)
  }

  async getLatestPrice(symbol: string): Promise<number | null> {
    const orderBook = await this.getOrderBook(symbol)
    if (!orderBook || orderBook.bids.length === 0 || orderBook.asks.length === 0) {
      return null
    }

    const bestBid = orderBook.bids[0].price
    const bestAsk = orderBook.asks[0].price
    return (bestBid + bestAsk) / 2
  }

  async calculateVolatility(symbol: string, periodMinutes: number = 15): Promise<number | null> {
    const key = `price_history:${symbol}`
    const now = Date.now()
    const startTime = now - (periodMinutes * 60 * 1000)

    const prices = await this.redis.zrangebyscore(
      key,
      startTime,
      now,
      'WITHSCORES'
    )

    if (prices.length < 4) {
      return null
    }

    const priceValues: number[] = []
    for (let i = 0; i < prices.length; i += 2) {
      priceValues.push(parseFloat(prices[i] as string))
    }

    if (priceValues.length < 2) {
      return null
    }

    const returns = []
    for (let i = 1; i < priceValues.length; i++) {
      const returnValue = Math.log(priceValues[i] / priceValues[i - 1])
      returns.push(returnValue)
    }

    const mean = returns.reduce((sum, ret) => sum + ret, 0) / returns.length
    const variance = returns.reduce((sum, ret) => sum + Math.pow(ret - mean, 2), 0) / returns.length
    const volatility = Math.sqrt(variance) * Math.sqrt(525600)

    return volatility
  }

  async storePricePoint(symbol: string, price: number, timestamp: number = Date.now()): Promise<void> {
    const key = `price_history:${symbol}`
    const maxAge = 24 * 60 * 60 * 1000
    
    await this.redis.zadd(key, timestamp, price.toString())
    await this.redis.zremrangebyscore(key, 0, timestamp - maxAge)
    await this.redis.expire(key, 86400)
  }

  async storeActiveOrder(symbol: string, order: Order): Promise<void> {
    const key = `active_orders:${symbol}`
    await this.redis.hset(key, order.id, JSON.stringify(order))
    await this.redis.expire(key, 86400)
  }

  async removeActiveOrder(symbol: string, orderId: string): Promise<void> {
    const key = `active_orders:${symbol}`
    await this.redis.hdel(key, orderId)
  }

  async getActiveOrders(symbol: string): Promise<Order[]> {
    const key = `active_orders:${symbol}`
    const orderData = await this.redis.hgetall(key)
    
    const orders: Order[] = []
    for (const orderJson of Object.values(orderData)) {
      try {
        orders.push(JSON.parse(orderJson) as Order)
      } catch (error) {
        console.error('Error parsing order data:', error)
      }
    }
    
    return orders
  }

  async clearActiveOrders(symbol: string): Promise<void> {
    const key = `active_orders:${symbol}`
    await this.redis.del(key)
  }

  async storePosition(symbol: string, position: number): Promise<void> {
    const key = `position:${symbol}`
    await this.redis.set(key, position.toString())
    await this.redis.expire(key, 86400)
  }

  async getPosition(symbol: string): Promise<number> {
    const key = `position:${symbol}`
    const position = await this.redis.get(key)
    return position ? parseFloat(position) : 0
  }

  async updatePosition(symbol: string, positionChange: number): Promise<number> {
    const currentPosition = await this.getPosition(symbol)
    const newPosition = currentPosition + positionChange
    await this.storePosition(symbol, newPosition)
    return newPosition
  }

  async storeStrategyState(symbol: string, state: Record<string, any>): Promise<void> {
    const key = `strategy_state:${symbol}`
    await this.redis.set(key, JSON.stringify(state))
    await this.redis.expire(key, 86400)
  }

  async getStrategyState(symbol: string): Promise<Record<string, any> | null> {
    const key = `strategy_state:${symbol}`
    const state = await this.redis.get(key)
    
    if (!state) {
      return null
    }

    try {
      return JSON.parse(state)
    } catch (error) {
      console.error('Error parsing strategy state:', error)
      return null
    }
  }
}