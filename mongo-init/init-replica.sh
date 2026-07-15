#!/bin/bash
set -e

echo "Waiting for node01, node02, node03 to accept connections..."

wait_for_node () {
  local host=$1
  until mongo --host "$host" --eval "db.adminCommand('ping')" > /dev/null 2>&1; do
    echo "  $host not ready yet, retrying in 2s..."
    sleep 2
  done
  echo "  $host is up."
}

wait_for_node node01:27017
wait_for_node node02:27017
wait_for_node node03:27017

echo "Checking if replica set is already initiated..."
STATUS=$(mongo --host node01:27017 --quiet --eval "rs.status().ok" 2>/dev/null || echo "0")

if [ "$STATUS" == "1" ]; then
  echo "Replica set already initiated. Skipping."
  exit 0
fi

echo "Initiating replica set..."
mongo --host node01:27017 <<EOF
var config = {
  "_id": "mongoSet",
  "members": [
    { "_id": 0, "host": "node01:27017" },
    { "_id": 1, "host": "node02:27017" },
    { "_id": 2, "host": "node03:27017" }
  ]
};
rs.initiate(config);
EOF

echo "Waiting for a PRIMARY to be elected..."
until [ "$(mongo --host node01:27017 --quiet --eval 'rs.isMaster().ismaster || rs.isMaster().secondary')" == "true" ]; do
  sleep 2
done

echo "Replica set mongoSet is initiated and ready."

# Optional: shrink the election timeout for faster failover in a demo/dev
# environment. Default is 10000ms. Lower values mean a shorter "no primary"
# window, but also a higher chance of unnecessary elections on brief network
# blips. Uncomment to apply:
#
# mongo --host node01:27017 --quiet --eval '
#   var cfg = rs.conf();
#   cfg.settings.electionTimeoutMillis = 2000;
#   rs.reconfig(cfg);
# '
