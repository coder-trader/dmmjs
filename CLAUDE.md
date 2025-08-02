# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Development Commands

- **Development**: `npm run dev` - Run with tsx for TypeScript execution
- **Build**: `npm run build` - Compile TypeScript to JavaScript
- **Production**: `npm start` - Run compiled JavaScript
- **Docker Build**: `npm run docker:build` - Build Docker containers
- **Docker Up**: `npm run docker:up` - Start services with docker-compose
- **Docker Down**: `npm run docker:down` - Stop all services
- **Docker Logs**: `npm run docker:logs` - View container logs

## Architecture Overview

This is a market maker trading bot with the following key components:

### Core Architecture
- **Exchange Connections** (`src/exchange-connection/`): Extensible WebSocket-based exchange integrations
- **Strategy Engine** (`src/strategy/`): Market making logic with volatility-based spread adjustment
- **Redis Integration** (`src/redis/`): Order book caching, price history storage, and persistent state management
- **Order Management** (`src/types/`): Type definitions for orders and market data

### Key Design Patterns
- **Base Exchange Pattern**: `BaseExchange` abstract class for implementing new exchanges
- **Event-Driven Architecture**: Uses EventEmitter for order updates and market data
- **Strategy Pattern**: Configurable market making strategy with adjustable parameters
- **Redis Pub/Sub**: Real-time order book distribution and price history tracking

### Exchange Connection Structure
```
BaseExchange (abstract)
├── MexcExchange (MEXC futures WebSocket API)
└── [Future exchanges extend BaseExchange]
```

### Market Making Strategy
- Volatility-based spread adjustment using Redis-stored price history
- Position limits and risk management
- Real-time order book processing
- Configurable parameters via environment variables
- **Persistent State Management**: All orders and positions stored in Redis for crash recovery

## Configuration

- Environment variables defined in `.env.example`
- Docker configuration in `docker-compose.yml`
- TypeScript configuration uses ES2022 with strict mode
- Redis used for order book caching and volatility calculations

## Key Files to Understand

- `src/main.ts`: Application entry point and orchestration
- `src/exchange-connection/base-exchange.ts`: Exchange interface definition
- `src/strategy/market-maker.ts`: Core trading strategy implementation
- `src/redis/redis-client.ts`: Redis integration and order book management
- `src/types/orders.ts`: Type definitions for trading operations

## Development Notes

- Uses WebSocket connections for real-time market data
- All exchanges must implement the BaseExchange interface
- Strategy parameters are configurable via environment variables
- Redis is required for order book caching and volatility calculations
- Docker setup includes Redis service automatically