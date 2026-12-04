#!/usr/bin/env bash
# e2e の image を digest で取る。取るのは registry（ghcr.io・Docker Hub）の向こうの手で、
# token の口が EOF で切れるなどの一時の誤りが、まれに起きる（AI-72。2026-12-04 の pagetray-e2e、
# run 47403296357 の 1 度目で、ghcr.io の /token が EOF を返して落ちた）。
# image は digest で固めてあるので、取り直しても取る物は変わらない。取るのだけを 3 度まで試し、
# 試験は流し直さない。取り直したら warning を出す（落ちずに済んだ回も、印で数えられるように）。
# 使い方: pull-image.sh <image@sha256:...>...
set -euo pipefail

tries=${PULL_IMAGE_TRIES:-3}
wait_seconds=${PULL_IMAGE_WAIT:-5}

for ref in "$@"; do
  for try in $(seq 1 "$tries"); do
    if docker pull --quiet "$ref"; then
      break
    fi
    if [ "$try" -eq "$tries" ]; then
      echo "::error::$ref を $tries 度取れなかった"
      exit 1
    fi
    echo "::warning::$ref の取得が落ちた（$try 度目）。$((wait_seconds * try)) 秒待って取り直す"
    sleep $((wait_seconds * try))
  done
done
