#!/usr/bin/env bash
# Update the portal on the NBTE server to the latest code. Run as: sudo -u nbte bash deploy/update.sh
set -euo pipefail
cd /opt/nbte-portal
PREV=$(git rev-parse HEAD)
git pull --ff-only
npm ci --no-audit --no-fund
npm run build
echo "Built $(git rev-parse --short HEAD) (previous: ${PREV:0:7}). Now run: sudo systemctl restart nbte-portal"
echo "To roll back: git checkout $PREV && npm ci && npm run build && sudo systemctl restart nbte-portal"
