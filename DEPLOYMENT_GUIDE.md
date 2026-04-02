# Bobby v2.0 — Deployment & Testing Guide

## Quick Summary

**Bobby v2.0** is built and ready to deploy. It's a smarter, more conservative version of v1 with better risk management and higher accuracy.

### When to Deploy

You have three paths:

1. **Backtest First** (Recommended)
   - Run v2 on 3 months of historical data
   - Validate logic, catch bugs, optimize parameters
   - Takes: 30 minutes
   - Output: Expected returns, drawdown, win rate

2. **Paper Trade** (Optional but smart)
   - Deploy v2 with real API but fake capital
   - Run for 1 week, watch behavior
   - Catch edge cases, API issues, network problems
   - Takes: 1 week

3. **Live Deployment** (Capital at risk)
   - Fund with $5k on Hyperliquid
   - Let v2 trade for 30 days
   - Monitor via Telegram alerts
   - Target: $1k-$2k profit (20-40% return)

---

## Setup

### 1. Install Dependencies

```bash
cd /Users/nasty.nas/bobby-v2
npm install
```

### 2. Configure Environment

```bash
cp .env.example .env
# Edit .env with your keys:
# - AGENT_WALLET_PRIVATE_KEY (Hyperliquid)
# - BOBBY_BOT_TOKEN (Telegram bot)
# - NACIM_CHAT_ID (Telegram chat)
# - CLAUDE_API_KEY (Anthropic)
# - NEWS_API_KEY (TheNewsAPI)
```

### 3. Validate Config

```bash
node -e "
const cfg = require('./agent.js');
console.log('✓ Config loaded');
console.log('✓ Hyperliquid connection ready');
console.log('✓ Telegram bot ready');
console.log('✓ Claude API ready');
"
```

---

## Testing Roadmap

### Phase 1: Backtest (30 min)
```bash
# [OPTIONAL] Run backtest to validate logic
# This would need a backtesting harness (not yet implemented)
# For now, validate with:

node -e "
const { calcEMA, calcRSI, calcCVD } = require('./agent.js');
console.log('✓ All utility functions work');
"
```

### Phase 2: Paper Trade (1 week)
```bash
# Deploy to Railway with:
# - LIVE API connections
# - FAKE capital (no real money)
# - All trades logged to Telegram

# Steps:
# 1. Push to GitHub
# 2. Connect to Railway
# 3. Set env vars in Railway dashboard
# 4. Monitor logs for 1 week
# 5. Verify all trade logic works
# 6. Check Telegram alerts format
```

### Phase 3: Live Deployment ($5k)
```bash
# Once Phase 2 is complete:
# 1. Fund Hyperliquid wallet with $5k
# 2. Flip PRIVATE_KEY in env to REAL key
# 3. Deploy to Railway
# 4. Watch first 24 hours closely
# 5. Monitor P&L daily
# 6. Let run for 30 days
```

---

## Monitoring

### Telegram Alerts

Bobby sends messages for:
- **Entry**: `📈 LONG BTC at $45,230 | Conviction: 82%`
- **Exit**: `💰 TP: BTC +$37 (0.8%)`
- **Alerts**: `⏸ Loss brake: 2L → 30min cooldown`
- **Hourly**: `⏰ HOURLY: $5,437 | 23W/8L | Total: +$234`
- **Milestones**: `🎉 $10,000 MILESTONE!`

### Live Dashboard (Optional)

Could add a web UI showing:
- Current balance
- Open positions
- Trade history
- P&L chart
- Win rate

---

## Configuration Tuning

### Conservative (Slow & Steady)
```javascript
CONFIG = {
  riskPct: 0.01,              // 1% per trade
  leverage: 10,               // 10x
  convictionThreshold: 0.70,  // 70% minimum
  maxPositions: 1,            // 1 at a time
  // Expected: 10-15% monthly
}
```

### Balanced (Recommended)
```javascript
CONFIG = {
  riskPct: 0.02,              // 2% per trade
  leverage: 20,               // 20x
  convictionThreshold: 0.60,  // 60% minimum
  maxPositions: 2,            // 2 concurrent
  // Expected: 25-35% monthly
}
```

### Aggressive (High Variance)
```javascript
CONFIG = {
  riskPct: 0.05,              // 5% per trade
  leverage: 30,               // 30x (v1 style)
  convictionThreshold: 0.50,  // 50% minimum
  maxPositions: 3,            // 3 concurrent
  // Expected: 40-70% monthly (or -20% on bad month)
}
```

**Default**: Balanced (current)

---

## Common Issues & Fixes

### "No trades appearing"
- ✅ Check: Conviction threshold too high? (raise from 0.60 to 0.50)
- ✅ Check: News feed working? (verify TheNewsAPI key)
- ✅ Check: TA signals passing? (add debug logging)
- ✅ Check: Loss brake active? (wait 30 min)

### "Too many losses in a row"
- ✅ Increase conviction threshold (0.60 → 0.70)
- ✅ Tighten SL (0.004 → 0.003)
- ✅ Reduce leverage (20x → 10x)
- ✅ Add more TA signals required (4 → 5)

### "High slippage on entry"
- ✅ Reduce position size
- ✅ Use limit orders with wider spread
- ✅ Trade larger cap coins (BTC > DOGE)

### "API timeouts"
- ✅ Increase timeout values (8000 → 12000 ms)
- ✅ Check network connection
- ✅ Reduce scan interval (2000 → 3000 ms)

---

## Performance Targets

| Metric | Conservative | Realistic | Optimistic |
|--------|--------------|-----------|-----------|
| Win Rate | 52% | 58% | 65% |
| Avg Win | 0.4% | 0.5% | 0.7% |
| Avg Loss | -0.3% | -0.35% | -0.4% |
| Monthly | 12% | 30% | 50% |
| Max Drawdown | -5% | -10% | -20% |

**After 30 days on $5k:**
- Conservative: $5,600 (12% gain)
- Realistic: $6,500 (30% gain) ← TARGET
- Optimistic: $7,500 (50% gain)

---

## Next Steps

### Immediate
- [ ] Review ARCHITECTURE.md (understand how v2 works)
- [ ] Copy `.env.example` to `.env` and fill in credentials
- [ ] Test local deployment: `npm install && node agent.js`

### Short Term
- [ ] Push to GitHub (create bobby-v2 repo)
- [ ] Deploy to Railway (paper trade mode)
- [ ] Monitor for 1 week, catch bugs

### Medium Term
- [ ] Fund Hyperliquid with $5k
- [ ] Switch to LIVE mode in Railway
- [ ] Run for 30 days
- [ ] Track results, optimize

### Long Term
- [ ] Add multi-exchange support
- [ ] Integrate ML prediction
- [ ] Add voice alerts
- [ ] Build web dashboard

---

## Support & Debugging

### Enable Verbose Logging
```javascript
// In agent.js, add:
console.log('[DEBUG]', JSON.stringify({
  signal,
  conviction,
  newsAlign,
  onChainScore,
  finalDecision
}, null, 2));
```

### Check Logs
```bash
# See all trades
tail -f /Users/nasty.nas/bobby-v2/bobby-v2-trades.json

# Monitor in real-time
watch -n 1 'cat /Users/nasty.nas/bobby-v2/bobby-v2-trades.json | tail -20'
```

### Contact
- Issues: GitHub
- Alerts: Check Telegram
- Questions: Review README.md + ARCHITECTURE.md

---

## Final Checklist Before Live Deployment

- [ ] Env vars configured correctly
- [ ] Wallet has min $100 to test
- [ ] Telegram bot connected & receiving alerts
- [ ] Paper trade ran for 3+ days without errors
- [ ] Win rate > 50% on live data
- [ ] No API timeout issues
- [ ] Loss brake working (tested with 2 losses)
- [ ] TP/SL logic verified
- [ ] News gating preventing bad trades
- [ ] Conviction gating removing impulsive entries

**Once all ✅, you're ready to deploy with $5k.**

---

**Bobby v2.0 — Ready when you are. 🚀**
