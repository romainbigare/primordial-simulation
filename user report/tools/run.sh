#!/bin/bash
# usage: run.sh 'js body'  (use "return" for result)
curl -s --max-time ${T:-580} --data-binary "$1" http://127.0.0.1:8899
