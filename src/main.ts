import { MexcExchange } from './exchange-connection/mexc-exchange'
import { RedisOrderBookManager } from './redis/redis-client'
import { MarketMakerStrategy, MarketMakerConfig } from './strategy/market-maker'

async function main() {
  console.log('Starting DMM Market Maker Bot')

  const apiKey = process.env.MEXC_API_KEY || ''
  const secretKey = process.env.MEXC_SECRET_KEY || ''
  const redisUrl = process.env.REDIS_URL || 'redis://localhost:6379'

  if (!apiKey || !secretKey) {
    console.error('MEXC_API_KEY and MEXC_SECRET_KEY environment variables are required')
    process.exit(1)
  }

  const redis = new RedisOrderBookManager(redisUrl)
  const exchange = new MexcExchange(apiKey, secretKey)

  const config: MarketMakerConfig = {
    symbol: process.env.TRADING_SYMBOL || 'BTCUSDT',
    baseSpread: parseFloat(process.env.BASE_SPREAD || '0.001'),
    maxSpread: parseFloat(process.env.MAX_SPREAD || '0.01'),
    minSpread: parseFloat(process.env.MIN_SPREAD || '0.0005'),
    orderSize: parseFloat(process.env.ORDER_SIZE || '0.001'),
    maxPosition: parseFloat(process.env.MAX_POSITION || '0.1'),
    volatilityMultiplier: parseFloat(process.env.VOLATILITY_MULTIPLIER || '5'),
    refreshInterval: parseInt(process.env.REFRESH_INTERVAL || '30000'),
    priceUpdateThreshold: parseFloat(process.env.PRICE_UPDATE_THRESHOLD || '0.001')
  }

  const marketMaker = new MarketMakerStrategy(exchange, redis, config)

  marketMaker.on('started', () => {
    console.log('Market maker strategy started')
  })

  marketMaker.on('stopped', () => {
    console.log('Market maker strategy stopped')
  })

  marketMaker.on('orderUpdate', (order) => {
    console.log(`Order ${order.id}: ${order.status} - ${order.side} ${order.quantity} at ${order.price}`)
  })

  marketMaker.on('positionUpdate', (position) => {
    console.log(`Current position: ${position}`)
  })

  process.on('SIGINT', async () => {
    console.log('Received SIGINT, shutting down gracefully...')
    await marketMaker.stop()
    await exchange.disconnect()
    await redis.disconnect()
    process.exit(0)
  })

  process.on('SIGTERM', async () => {
    console.log('Received SIGTERM, shutting down gracefully...')
    await marketMaker.stop()
    await exchange.disconnect()
    await redis.disconnect()
    process.exit(0)
  })

  try {
    await redis.connect()
    await exchange.connect()
    await marketMaker.start()

    console.log(`Market maker running for ${config.symbol}`)
    console.log(`Base spread: ${config.baseSpread * 100}%`)
    console.log(`Order size: ${config.orderSize}`)
    console.log(`Max position: ${config.maxPosition}`)

  } catch (error) {
    console.error('Error starting market maker:', error)
    process.exit(1)
  }
}

main().catch(console.error)