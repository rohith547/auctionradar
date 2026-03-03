# Use official Playwright image — has Chromium + all Linux deps pre-installed
FROM mcr.microsoft.com/playwright:v1.50.0-jammy

WORKDIR /app

# Install dependencies
COPY package*.json ./
RUN npm ci

# Copy source
COPY . .

# Data directory for SQLite (mount a Railway volume here for persistence)
RUN mkdir -p /data
ENV DB_PATH=/data/auctionradar.db

# Start the bot + scheduler
CMD ["node", "scheduler.js"]
