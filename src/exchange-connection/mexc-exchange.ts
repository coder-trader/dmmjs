import WebSocket from 'ws'
import crypto from 'crypto'
import { BaseExchange } from './base-exchange'
import { Order, OrderRequest, CancelOrderRequest, OrderBook, OrderType, OrderSide, OrderStatus } from '../types/orders'

interface MexcOrderBookData {
  asks: [string, string][]
  bids: [string, string][]
  symbol: string
  version: number
}

interface MexcOrderResponse {
  orderId: string
  symbol: string
  side: string
  type: string
  origQty: string
  price: string
  status: string
  timeInForce: string
  clientOrderId: string
}

export class MexcExchange extends BaseExchange {
  private ws: WebSocket | null = null
  private baseUrl = 'wss://contract.mexc.com/ws'
  private subscribedSymbols = new Set<string>()
  private pingInterval: NodeJS.Timeout | null = null

  async connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      try {
        this.ws = new WebSocket(this.baseUrl)

        this.ws.on('open', () => {
          console.log('Connected to MEXC WebSocket')
          this.emitConnected()
          this.startPing()
          resolve()
        })

        this.ws.on('message', (data) => {
          this.handleMessage(Buffer.from(data as ArrayBuffer))
        })

        this.ws.on('error', (error) => {
          console.error('MEXC WebSocket error:', error)
          this.emitError(error)
          reject(error)
        })

        this.ws.on('close', () => {
          console.log('MEXC WebSocket connection closed')
          this.emitDisconnected()
          this.stopPing()
        })
      } catch (error) {
        reject(error)
      }
    })
  }

  async disconnect(): Promise<void> {
    if (this.ws) {
      this.stopPing()
      this.ws.close()
      this.ws = null
    }
  }

  async subscribeToOrderBook(symbol: string): Promise<void> {
    if (!this.isConnected || !this.ws) {
      throw new Error('Not connected to exchange')
    }

    const message = {
      method: 'SUBSCRIPTION',
      params: [`spot@public.bookTicker.v3.api@${symbol}`]
    }

    this.ws.send(JSON.stringify(message))
    this.subscribedSymbols.add(symbol)
    console.log(`Subscribed to order book for ${symbol}`)
  }

  async unsubscribeFromOrderBook(symbol: string): Promise<void> {
    if (!this.isConnected || !this.ws) {
      throw new Error('Not connected to exchange')
    }

    const message = {
      method: 'UNSUBSCRIPTION',
      params: [`spot@public.bookTicker.v3.api@${symbol}`]
    }

    this.ws.send(JSON.stringify(message))
    this.subscribedSymbols.delete(symbol)
    console.log(`Unsubscribed from order book for ${symbol}`)
  }

  async placeOrder(orderRequest: OrderRequest): Promise<Order> {
    const timestamp = Date.now()
    const params = {
      symbol: orderRequest.symbol,
      side: orderRequest.side,
      type: orderRequest.type,
      quantity: orderRequest.quantity.toString(),
      ...(orderRequest.price && { price: orderRequest.price.toString() }),
      ...(orderRequest.clientOrderId && { newClientOrderId: orderRequest.clientOrderId }),
      timestamp: timestamp.toString()
    }

    const signature = this.generateSignature(params)
    const message = {
      method: 'order.place',
      params: {
        ...params,
        signature,
        apiKey: this.apiKey
      },
      id: Math.floor(Math.random() * 1000000)
    }

    return new Promise((resolve, reject) => {
      if (!this.ws) {
        reject(new Error('Not connected'))
        return
      }

      const messageHandler = (data: Buffer) => {
        try {
          const response = JSON.parse(data.toString())
          if (response.id === message.id) {
            if (response.error) {
              reject(new Error(response.error.msg))
            } else {
              const order = this.mapToOrder(response.result)
              resolve(order)
            }
            this.ws?.off('message', messageHandler)
          }
        } catch (error) {
          reject(error)
        }
      }

      this.ws.on('message', messageHandler)
      this.ws.send(JSON.stringify(message))

      setTimeout(() => {
        this.ws?.off('message', messageHandler)
        reject(new Error('Order request timeout'))
      }, 30000)
    })
  }

  async cancelOrder(cancelRequest: CancelOrderRequest): Promise<boolean> {
    const timestamp = Date.now()
    const params = {
      symbol: cancelRequest.symbol,
      ...(cancelRequest.orderId && { orderId: cancelRequest.orderId }),
      ...(cancelRequest.clientOrderId && { origClientOrderId: cancelRequest.clientOrderId }),
      timestamp: timestamp.toString()
    }

    const signature = this.generateSignature(params)
    const message = {
      method: 'order.cancel',
      params: {
        ...params,
        signature,
        apiKey: this.apiKey
      },
      id: Math.floor(Math.random() * 1000000)
    }

    return new Promise((resolve, reject) => {
      if (!this.ws) {
        reject(new Error('Not connected'))
        return
      }

      const messageHandler = (data: Buffer) => {
        try {
          const response = JSON.parse(data.toString())
          if (response.id === message.id) {
            if (response.error) {
              reject(new Error(response.error.msg))
            } else {
              resolve(true)
            }
            this.ws?.off('message', messageHandler)
          }
        } catch (error) {
          reject(error)
        }
      }

      this.ws.on('message', messageHandler)
      this.ws.send(JSON.stringify(message))

      setTimeout(() => {
        this.ws?.off('message', messageHandler)
        reject(new Error('Cancel request timeout'))
      }, 30000)
    })
  }

  async getBalance(): Promise<Record<string, number>> {
    const timestamp = Date.now()
    const params = {
      timestamp: timestamp.toString()
    }

    const signature = this.generateSignature(params)
    const message = {
      method: 'account.status',
      params: {
        ...params,
        signature,
        apiKey: this.apiKey
      },
      id: Math.floor(Math.random() * 1000000)
    }

    return new Promise((resolve, reject) => {
      if (!this.ws) {
        reject(new Error('Not connected'))
        return
      }

      const messageHandler = (data: Buffer) => {
        try {
          const response = JSON.parse(data.toString())
          if (response.id === message.id) {
            if (response.error) {
              reject(new Error(response.error.msg))
            } else {
              const balances: Record<string, number> = {}
              response.result.balances?.forEach((balance: any) => {
                balances[balance.asset] = parseFloat(balance.free)
              })
              resolve(balances)
            }
            this.ws?.off('message', messageHandler)
          }
        } catch (error) {
          reject(error)
        }
      }

      this.ws.on('message', messageHandler)
      this.ws.send(JSON.stringify(message))

      setTimeout(() => {
        this.ws?.off('message', messageHandler)
        reject(new Error('Balance request timeout'))
      }, 30000)
    })
  }

  private handleMessage(data: Buffer): void {
    try {
      const message = JSON.parse(data.toString())

      if (message.channel && message.channel.includes('bookTicker')) {
        this.handleOrderBookUpdate(message)
      } else if (message.e === 'executionReport') {
        this.handleOrderUpdate(message)
      }
    } catch (error) {
      console.error('Error parsing message:', error)
    }
  }

  private handleOrderBookUpdate(message: any): void {
    try {
      const symbol = message.symbol || message.s
      const orderBook: OrderBook = {
        symbol,
        bids: message.b ? [{ price: parseFloat(message.b), quantity: parseFloat(message.B) }] : [],
        asks: message.a ? [{ price: parseFloat(message.a), quantity: parseFloat(message.A) }] : [],
        timestamp: Date.now()
      }

      this.emitOrderBook(orderBook)
    } catch (error) {
      console.error('Error handling order book update:', error)
    }
  }

  private handleOrderUpdate(message: any): void {
    try {
      const order = this.mapToOrder(message)
      this.emitOrder(order)
    } catch (error) {
      console.error('Error handling order update:', error)
    }
  }

  private mapToOrder(data: any): Order {
    return {
      id: data.orderId || data.i,
      symbol: data.symbol || data.s,
      side: data.side || data.S,
      type: data.type || data.o,
      quantity: parseFloat(data.origQty || data.q),
      price: data.price ? parseFloat(data.price) : undefined,
      status: this.mapOrderStatus(data.status || data.X),
      timestamp: data.transactTime || data.T || Date.now(),
      clientOrderId: data.clientOrderId || data.c
    }
  }

  private mapOrderStatus(status: string): OrderStatus {
    switch (status) {
      case 'NEW':
        return OrderStatus.NEW
      case 'PARTIALLY_FILLED':
        return OrderStatus.PARTIALLY_FILLED
      case 'FILLED':
        return OrderStatus.FILLED
      case 'CANCELED':
        return OrderStatus.CANCELED
      case 'REJECTED':
        return OrderStatus.REJECTED
      default:
        return OrderStatus.NEW
    }
  }

  private generateSignature(params: Record<string, string>): string {
    const queryString = Object.keys(params)
      .sort()
      .map(key => `${key}=${params[key]}`)
      .join('&')

    return crypto
      .createHmac('sha256', this.secretKey)
      .update(queryString)
      .digest('hex')
  }

  private startPing(): void {
    this.pingInterval = setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.ping()
      }
    }, 30000)
  }

  private stopPing(): void {
    if (this.pingInterval) {
      clearInterval(this.pingInterval)
      this.pingInterval = null
    }
  }
}