#!/bin/bash
curl -s --max-time ${T:-590} --data-binary "$1" http://127.0.0.1:${PORT:-8899}
