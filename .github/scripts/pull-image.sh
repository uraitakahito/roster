#!/usr/bin/env bash
# e2e の image を digest で取る。取るのは registry（ghcr.io・ECR Public・Docker Hub）の向こうの手で、
# 2 つの形で落ちる。
# - 一時の誤り: token の口が EOF で切れるなど（AI-72。2026-12-04 の pagetray-e2e、run 47403296357 の 1 度目で、
#   ghcr.io の /token が EOF を返して落ちた）。同じ registry で取り直せば通る。
# - registry が断り続ける: 匿名で取る量の上限など（AI-117。2026-12-26 の nats-e2e、run 51924228741 の 1 度目で、
#   ECR Public が 3 度とも toomanyrequests: Data limit exceeded を返した。GitHub の runner は IP を分け合うので、
#   こちらの取る量と関わりなく当たる）。同じ registry で取り直しても通らない。
# image は digest で固めてあるので、取り直しても、同じ digest の写しを別の registry から取っても、取る物は変わらない
# （docker が中身を digest で照らす）。そこで 1 つの image に写しの ref をいくつも書けるようにし、
# 前の ref から順に、ref ごとに 3 度まで試す。試験は流し直さない。取り直した・替えた回は warning を出す
# （落ちずに済んだ回も、印で数えられるように）。
# 使い方: pull-image.sh <image@sha256:...>[,<同じ digest の写し@sha256:...>...]...
#   取れた ref を、引数の順に 1 行ずつ標準出力に出す（写しから取った時は、その ref で起こす）。
set -euo pipefail

tries=${PULL_IMAGE_TRIES:-3}
wait_seconds=${PULL_IMAGE_WAIT:-5}

pull() {
  local ref=$1 try
  for try in $(seq 1 "$tries"); do
    # docker の出力は標準エラーへ。標準出力には、取れた ref だけを出す。
    if docker pull --quiet "$ref" >&2; then
      return 0
    fi
    if [ "$try" -lt "$tries" ]; then
      echo "::warning::$ref の取得が落ちた（$try 度目）。$((wait_seconds * try)) 秒待って取り直す" >&2
      sleep $((wait_seconds * try))
    fi
  done
  return 1
}

for arg in "$@"; do
  IFS=, read -ra refs <<<"$arg"
  got=
  for i in "${!refs[@]}"; do
    if pull "${refs[i]}"; then
      got=${refs[i]}
      break
    fi
    if [ "$((i + 1))" -lt "${#refs[@]}" ]; then
      echo "::warning::${refs[i]} を $tries 度取れなかった。次の写し ${refs[i + 1]} から取る" >&2
    fi
  done
  if [ -z "$got" ]; then
    echo "::error::$arg を取れなかった（写し ${#refs[@]} つとも、$tries 度ずつ試した）" >&2
    exit 1
  fi
  echo "$got"
done
