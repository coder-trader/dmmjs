# DMM Market Maker Bot

A TypeScript-based market maker algorithm that connects to MEXC exchange via WebSocket, uses Redis for order book management, and implements volatility-based spread adjustment.

## Features

- **Extensible Exchange Architecture**: Easily add support for other exchanges
- **Real-time Order Book Processing**: WebSocket connection to MEXC futures API
- **Redis Integration**: Order book caching, price history storage, and persistent state management
- **Volatility-Based Spread Adjustment**: Dynamic spread calculation based on market volatility
- **Docker Support**: Complete containerized deployment
- **Risk Management**: Position limits and configurable parameters

## Architecture

```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│   MEXC Exchange │    │     Redis       │    │ Market Maker    │
│   (WebSocket)   │◄──►│  (Order Books)  │◄──►│   Strategy      │
│                 │    │  (Price History)│    │                 │
└─────────────────┘    └─────────────────┘    └─────────────────┘
```

## Quick Start with Docker

1. **Clone and setup**:
   ```bash
   git clone <repository>
   cd dmmjs
   cp .env.example .env
   ```

2. **Configure environment variables** in `.env`:
   ```bash
   MEXC_API_KEY=your_mexc_api_key_here
   MEXC_SECRET_KEY=your_mexc_secret_key_here
   TRADING_SYMBOL=BTCUSDT
   ORDER_SIZE=0.001
   ```

3. **Build and run with Docker**:
   ```bash
   npm run docker:build
   npm run docker:up
   ```

4. **Monitor logs**:
   ```bash
   npm run docker:logs
   ```

5. **Stop the bot**:
   ```bash
   npm run docker:down
   ```

## Local Development

1. **Install dependencies**:
   ```bash
   npm install
   ```

2. **Start Redis** (required):
   ```bash
   docker run -d -p 6379:6379 redis:7-alpine
   ```

3. **Run in development mode**:
   ```bash
   npm run dev
   ```

## Configuration

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `MEXC_API_KEY` | MEXC API key | Required |
| `MEXC_SECRET_KEY` | MEXC secret key | Required |
| `REDIS_URL` | Redis connection URL | `redis://localhost:6379` |
| `TRADING_SYMBOL` | Trading pair symbol | `BTCUSDT` |
| `BASE_SPREAD` | Base spread percentage | `0.001` (0.1%) |
| `MAX_SPREAD` | Maximum spread | `0.01` (1%) |
| `MIN_SPREAD` | Minimum spread | `0.0005` (0.05%) |
| `ORDER_SIZE` | Order size in base currency | `0.001` |
| `MAX_POSITION` | Maximum position size | `0.1` |
| `VOLATILITY_MULTIPLIER` | Volatility impact on spread | `5` |
| `REFRESH_INTERVAL` | Order refresh interval (ms) | `30000` |
| `PRICE_UPDATE_THRESHOLD` | Price change threshold for order updates | `0.001` |

### Strategy Parameters

- **Base Spread**: Starting spread percentage for bid/ask orders
- **Volatility Multiplier**: How much volatility affects spread (higher = more reactive)
- **Position Limits**: Maximum long/short position to prevent excessive risk
- **Order Size**: Fixed order size for each market making order
- **Refresh Interval**: How often to check and refresh orders

## MEXC API Setup

1. Create an account on [MEXC](https://www.mexc.com/)
2. Generate API keys in your account settings
3. Enable futures trading permissions
4. Set IP whitelist if required
5. Use testnet for initial testing

## Adding New Exchanges

To add support for another exchange:

1. **Create new exchange class**:
   ```typescript
   // src/exchange-connection/new-exchange.ts
   export class NewExchange extends BaseExchange {
     // Implement required methods
   }
   ```

2. **Implement required methods**:
   - `connect()`: Establish WebSocket connection
   - `disconnect()`: Close connections
   - `subscribeToOrderBook()`: Subscribe to order book updates
   - `placeOrder()`: Place market/limit orders
   - `cancelOrder()`: Cancel existing orders
   - `getBalance()`: Get account balances

3. **Update main.ts** to use the new exchange

## State Persistence

The bot now stores all critical state in Redis for consistency and recovery:

- **Active Orders**: All active orders are persisted to Redis (`active_orders:{symbol}`)
- **Current Position**: Position tracking persisted to Redis (`position:{symbol}`)
- **Price History**: Historical prices for volatility calculation (`price_history:{symbol}`)
- **Order Books**: Real-time order book data cached in Redis (`orderbook:{symbol}`)

### Benefits
- **Crash Recovery**: Bot can restart and recover exact state
- **Position Consistency**: No position miscalculation after restarts
- **Order Management**: Can cancel orders placed in previous sessions
- **External Monitoring**: Monitor bot state via Redis CLI

### State Recovery
On startup, the bot automatically:
1. Recovers active orders from Redis
2. Restores current position 
3. Logs recovered state for verification
4. Warns if existing orders are found

## Monitoring and Logs

- **Application logs**: Available via `npm run docker:logs`
- **Redis monitoring**: Use Redis CLI or monitoring tools
- **Order status**: Monitor via application events and logs
- **Position tracking**: Real-time position updates in logs
- **State inspection**: Use Redis CLI to inspect bot state

## Risk Warnings

⚠️ **Trading involves financial risk. This software is for educational purposes.**

- Always test with small amounts first
- Use testnet environments when available
- Monitor positions and set appropriate limits
- Understand the market maker strategy risks
- Never risk more than you can afford to lose

## Troubleshooting

### Common Issues

1. **WebSocket connection fails**:
   - Check API credentials
   - Verify network connectivity
   - Ensure IP whitelist is configured

2. **Redis connection errors**:
   - Verify Redis is running
   - Check Redis URL configuration
   - Ensure Redis is accessible from container

3. **Order placement fails**:
   - Check account balance
   - Verify trading permissions
   - Review order size limits

### Debug Mode

Set `NODE_ENV=development` for additional logging.

## License

MIT License - see LICENSE file for details.