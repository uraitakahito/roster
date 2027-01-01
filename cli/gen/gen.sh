#!/usr/bin/env bash
# server（castlist・artifact-shelf・message-records・four-keys・local-issues・resource-scheduler）の定義から、roster が呼ぶ TypeScript の client（cli/gen/<repo>-client/）を作り直す（AI-36）。
# 生成した TS（src/）と、tsc で build した JS（dist-cjs/）と型（dist-types/）を repo に入れ、手で直さない。
# roster は build 無しで動くので、ESM の roster からは dist-cjs/ を createRequire で読む（生成した TS は拡張子の無い import なので、
# Node が型を消して直に動かす形は通らない）。
#   cli/gen/gen.sh           定義を下の DEFS の tag から取り直し、client を作り直して置き換える
#   cli/gen/gen.sh --check   取った定義（cli/gen/model/）が下の digest と合うか、作り直した client と入れてある物が同じかを見る（CI が流す）。
#                            違えば exit 1。定義は取りに行かない（入れてある物を digest で見る）
# 要る物: curl（8.1 から。取り損ねの host を出すため）・unzip・jq・shasum か sha256sum・node と cli/node_modules（pnpm install。tsc と、client が引く @smithy/* など）。
# Smithy の CLI は JRE を同梱しているので、Java は要らない。
# 生成器のバージョンは cli/gen/smithy-build.json に書く。そこに名指した Maven の物は、公開から 2 日たっていなければ使わない
# （pnpm の minimumReleaseAge に合わせた物。名指した物だけを見て、それが引く物は見ない）。
# 作り方は message-records（前の名 pagetray）の ci/gen.sh に倣う（Smithy の CLI のバージョンと digest も同じ。cache の folder は roster 用に分ける）。
# 作るのは cli/gen/build（git は無視）。macOS の bash（3.2）でも動く書き方にする。
set -euo pipefail

SMITHY_VERSION=1.74.1
# release の digest（https://github.com/smithy-lang/smithy/releases/tag/1.74.1）。
# バージョンは smithy-build.json の trait の package（smithy-aws-traits など）と同じにする。上げる時は 2 か所と digest を一緒に替える。
sha_for() {
  case "$1" in
    darwin-aarch64) echo ebb5e931936aa503055b4620c4981319f2b060656482553ada0151235ff0f1ac ;;
    darwin-x86_64) echo 06b5fa6660fd3ab0281511af1d04f3128e10fa6220c552bc2b94ff18d660886d ;;
    linux-aarch64) echo c563b5387c66fe04b8c459178dfcc08316798bc107c03fd92474dd8a0c028850 ;;
    linux-x86_64) echo 6b50c0b9f2443400bb7115b9badb54b3609816ec5fb4f625954eadd2f6b2f52a ;;
    *) return 1 ;;
  esac
}
# 取る定義を固める所。ここだけに書く。1 行に 1 つの file:
#   <repo> <release の tag（か commit）> <repo の中の path> <SHA-256> [<この file の service から作る client の shape id>]
# 2 つ目の欄は、raw.githubusercontent.com の path に入れる ref。ふつうは release の tag。まだ release していないバージョンを試す間だけ、PR の head の commit を書いてよい
# （digest で中身を固めるのは同じ）。
# 取った file は cli/gen/model/<repo>/ に置く。5 つ目の欄がある行ごとに、client を cli/gen/<repo>-client/ に作る。
# 上げる・足す時は行を替えて gen.sh を流し、取った定義と作り直した client を同じ commit に入れる。
# artifact-shelf（ai.artifactshelf。ページと file）と message-records（ai.messagerecords。前の名 pagetray の 3.0.0 からメッセージの記録だけ）の定義は ai.common を使うが、
# それは castlist の common.smithy を使う。AI-59 で 2 つに分けた。どちらの tag の model/castlist/ の写しも castlist v5.0.0 を固めた物で
# （common.smithy は v5.1.0 と同じ）、v5.1.1・v5.2.0・v6.0.0・v6.1.0 とは doc の注 1 行（受けない要求の `Host` の書き方。t-3xtr）だけが、v6.2.0〜v6.4.0 とはそれと doc の注 2 行（「頁」を「ページ」に。t-wjd7）だけが、v6.5.0・v7.0.0・v7.1.0・v7.2.0・v7.3.0・v7.4.0 とはさらに doc の注 3 行（名の替わり。t-pdu8）だけが違う。shape は同じなので、作る client は替わらない。
DEFS="
castlist v7.4.0 model/model/common.smithy dfd55562ccdbad04c4d84f4507160e69057101785c8a76b0d9ccd27affd07d31
castlist v7.4.0 model/model/castlist.smithy 340109d0b57c87675dbd6489421f99b07168f10193827f919d534a2c760995ac ai.castlist#Castlist
castlist v7.4.0 model/model/sessions.smithy 4f1dce0184befe8b0a343ac0571049483a216c89bab829037f50629c5ceb4d2a
artifact-shelf v2.3.0 model/model/artifact-shelf.smithy 239ad934c91f9d0f4242d57870977213858cd6ebf5133f2fb6d228908755b313 ai.artifactshelf#ArtifactShelf
message-records v5.1.0 model/model/message-records.smithy b87c44b5061f7487a1f053cacd9cb285aea021f0ff610423bcfea9d7b20d5e2b ai.messagerecords#MessageRecords
four-keys v0.2.1 model/model/four-keys.smithy 4de73e403582c7ca24d9a6bdeea57d1c731cb1f4d25eefa884656f0662cb38d5 dev.fourkeys#FourKeys
local-issues v0.3.0 model/model/local-issues.smithy 9c94160bfca6c29cec2298e236fd462be820af6d1b3699c17cfd48ea58798cc2 dev.localissues#LocalIssues
resource-scheduler v0.6.0 model/model/resource-scheduler.smithy dc75dc265b7f6229de9a2c6d0a890ebc81f3995c9a98256791ea39188c98df93 dev.resourcescheduler#ResourceScheduler
"
MIN_AGE_SECONDS=$((2 * 24 * 60 * 60))
# つなぎの一時の失敗（github.com や Maven Central への時間切れ）は、少し待って送り直す（message-records の ci/gen.sh と同じ）。
# 送り直すのは時間切れ・429・5xx・つなぐ前の断り。404 などの書き違いは早く落とす（--retry-all-errors は使わない）。
# 429（混んだ時の断り）は、送り直しの 25 秒ほどでは収まらないことがある。github.com の zip は、CI では認証を付けて取り
# （下の 2 の fetch_smithy_cli）、Maven の物の pom の見出しは、429 を返さない Google のミラーに先に聞く（下の 3 の fetch_first）。
CURL_RETRY="--retry 5 --retry-connrefused --retry-delay 5 --connect-timeout 20"
# pom の見出しを取る時の、1 回の要求の上限の秒（繋がった後に答えない置き場で止まり続けないため。t-24ys）。
POM_MAX_TIME=30

gen=$(cd "$(dirname "$0")" && pwd)
cli=$(dirname "$gen")
check=false
case "${1:-}" in
  --check) check=true ;;
  "") ;;
  *) echo "使い方: cli/gen/gen.sh [--check]" >&2; exit 2 ;;
esac

ng() {
  echo "NG: $*" >&2
  exit 1
}
sha256() { if command -v sha256sum >/dev/null; then sha256sum "$1" | cut -d' ' -f1; else shasum -a 256 "$1" | cut -d' ' -f1; fi; }
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
[ -x "$cli/node_modules/.bin/tsc" ] || ng "cli/node_modules が無い（cli/ で pnpm install --frozen-lockfile を打つ）"

# 1. 取った定義（cli/gen/model/）。--check は入れてある物を digest で見るだけ。ほかは tag から取り直してから見る。
copies="$gen/model"
defs() { echo "$DEFS" | sed '/^$/d'; }
if ! $check; then
  defs | while read -r repo tag path want service; do
    f=$(basename "$path")
    mkdir -p "$work/model/$repo"
    curl -fsSL $CURL_RETRY -o "$work/model/$repo/$f" "https://raw.githubusercontent.com/uraitakahito/$repo/$tag/$path"
    got=$(sha256 "$work/model/$repo/$f")
    [ "$got" = "$want" ] || ng "$repo の $tag の $path が、固めた digest と違う（${got}。$want のはず）。cli/gen/model/ は替えない"
  done
  rm -rf "$copies"
  cp -R "$work/model" "$copies"
fi
defs | while read -r repo tag path want service; do
  f="$repo/$(basename "$path")"
  [ -f "$copies/$f" ] || ng "取った定義が無い: cli/gen/model/${f}（cli/gen/gen.sh を流す）"
  got=$(sha256 "$copies/$f")
  [ "$got" = "$want" ] || ng "cli/gen/model/$f が $repo の $tag の物と違う（${got}。$want のはず）"
done
want_files=$(defs | while read -r repo tag path rest; do echo "$repo/$(basename "$path")"; done | sort)
have_files=$(cd "$copies" && find . -type f | sed 's|^\./||' | sort)
[ "$want_files" = "$have_files" ] || ng "cli/gen/model/ の file が DEFS と合わない（DEFS: $(echo $want_files)。在る物: $(echo $have_files)）"

# 作る client: <repo>=<service>。
clients=$(defs | while read -r repo tag path want service; do [ -z "$service" ] || echo "$repo=$service"; done)
[ -n "$clients" ] || ng "DEFS に client を作る行（5 つ目の欄）が無い"

# 2. Smithy の CLI を取る（バージョンと digest を確かめ、cache に置く）。
os=$(uname -s | tr '[:upper:]' '[:lower:]')
arch=$(uname -m)
[ "$arch" = arm64 ] && arch=aarch64
platform="$os-$arch"
want=$(sha_for "$platform") || ng "Smithy の CLI の無い platform: $platform"
cache="${XDG_CACHE_HOME:-$HOME/.cache}/roster-smithy/$SMITHY_VERSION-$platform"
smithy="$cache/smithy-cli-$platform/bin/smithy"
# zip を取る。CI で GITHUB_TOKEN が在れば、認証を付けて releases API から取る（t-24ys。台帳 #1306）。
# 認証の無い github.com への要求は出どころの IP で数えられ、runner は IP を分け合うので、混むと 429 で断られる（#1228 と見る。
# 断った host は確かめていない。次に落ちたら、curl_zip が出す host で見分ける。転送先の置き場が断っていたなら、token では直らない）。
# token は CI（GITHUB_ACTIONS が true）でだけ GITHUB_TOKEN から読む（手元の shell にほかの用の token があっても、api.github.com へ
# 送らない）。命令の行に書かず、$work（終わりに消す）の中の file から -H @ で渡す（ps にも log にも出さない）。API が返す
# asset の転送先（置き場の host）へは、host が替わるので curl が Authorization を送らない（--location-trusted は使わない）。
# token が無い時（手元）は、認証なしで取る。API が断った時は、認証なしへ戻さずに落とす（黙って戻すと、CI の token の
# 道が壊れても気づかない）。取った後の digest の確かめは、どちらの道でも同じ。
# zip を取り損ねた時は、最後に答えた host と状態の code を出す（429 を返したのが github.com・api.github.com か、転送先の
# 置き場か、を次に見分けるため。転送先の URL は署名の query を持つので、全体は出さない）。
curl_zip() {
  local where
  where=$(curl -fsSL $CURL_RETRY -w '%{urle.host} %{http_code}' "$@") ||
    ng "Smithy の CLI の zip を取れない（最後に答えた host と code: ${where:-無し}）"
}
fetch_smithy_cli() {
  local out=$1 token="" auth release code hint="" asset
  [ "${GITHUB_ACTIONS:-}" != true ] || token=${GITHUB_TOKEN:-}
  if [ -z "$token" ]; then
    curl_zip -o "$out" "https://github.com/smithy-lang/smithy/releases/download/$SMITHY_VERSION/smithy-cli-$platform.zip"
    return
  fi
  auth="$work/github-auth"
  release="$work/github-release.json"
  (umask 077 && printf 'Authorization: Bearer %s\n' "$token" >"$auth")
  if ! code=$(curl -fsSL $CURL_RETRY -H "@$auth" -H 'Accept: application/vnd.github+json' -w '%{http_code}' -o "$release" \
    "https://api.github.com/repos/smithy-lang/smithy/releases/tags/$SMITHY_VERSION"); then
    [ "$code" != 401 ] || hint="。token が断られた。step の GITHUB_TOKEN を見る"
    ng "Smithy の $SMITHY_VERSION の release を GitHub の API で読めない（api.github.com が答えた code: ${code:-無し}${hint}）"
  fi
  asset=$(jq -r --arg name "smithy-cli-$platform.zip" '[.assets[] | select(.name == $name) | .url] | if length == 1 then .[0] else "" end' "$release") ||
    ng "Smithy の $SMITHY_VERSION の release の答えを jq で読めない（jq が無いか、api.github.com の答えが JSON でない）"
  # token を渡すのは GitHub の API の asset だけ（API の答えが思わぬ URL を返しても、そこへは送らない）。
  case "$asset" in
    https://api.github.com/repos/smithy-lang/smithy/releases/assets/*) ;;
    *) ng "Smithy の $SMITHY_VERSION の release に smithy-cli-$platform.zip の asset が無い" ;;
  esac
  curl_zip -H "@$auth" -H 'Accept: application/octet-stream' -o "$out" "$asset"
  rm -f "$auth"
}
# cache（手元の folder と、CI の actions/cache）には、取った zip を残す。毎回 zip の digest を見てから、zip から開き直す
# （開いた物を cache から戻してそのまま使うと、digest を見ないまま走らせることになるため）。
zip="$cache/cli.zip"
if [ ! -f "$zip" ] || [ "$(sha256 "$zip")" != "$want" ]; then
  rm -rf "$cache"
  mkdir -p "$cache"
  fetch_smithy_cli "$zip"
  got=$(sha256 "$zip")
  [ "$got" = "$want" ] || ng "Smithy の CLI の digest が違う（${got}。$want のはず）"
fi
rm -rf "$cache/smithy-cli-$platform"
unzip -q -o "$zip" -d "$cache"
[ -x "$smithy" ] || ng "Smithy の CLI の zip に bin/smithy が無い"

# 3. 生成器（Maven の物）が、公開から 2 日たっているか。
# 依存は JSON として読む（.maven.dependencies）。どれも group:artifact:バージョン の形でなければ断る。
# 公開の時刻は増えないので、一度 2 日を越えたと見た物は、cache に印を置き、次からは Maven Central に聞かない
# （CI の見張りの試しで何度も流すと、Maven Central が 429 で断ることがあった。#211）。
now=$(date -u +%s)
deps=$(jq -r '.maven.dependencies // [] | .[]' "$gen/smithy-build.json") || ng "cli/gen/smithy-build.json を JSON として読めない"
[ -n "$deps" ] || ng "cli/gen/smithy-build.json に Maven の依存が無い"
# Maven の物の取り先の並び（cli/gen/smithy-build.json の .maven.repositories の url）。並びの順に聞き、取れなければ次へ進む（t-24ys）。
# 1 番目は Google の Maven Central のミラー（429 を返さないが、写しが数時間遅れる）、2 番目は Maven Central（予備）。
# 並びが無ければ止める（黙って Maven Central だけに戻さない）。jar は smithy build（Smithy の CLI）が同じ並びで取る。
repos=$(jq -r '.maven.repositories // [] | .[] | .url // ""' "$gen/smithy-build.json") ||
  ng "cli/gen/smithy-build.json を JSON として読めない"
[ -n "$repos" ] || ng "cli/gen/smithy-build.json に Maven の取り先（.maven.repositories）が無い"
for base in $repos; do
  echo "$base" | grep -Eqx 'https://[A-Za-z0-9.-]+(/[A-Za-z0-9._-]+)*' || ng "Maven の取り先の形が違う: $base"
done
# fetch_first <出す file> <置き場の中の path> <上限の秒> [curl の旗…]: 取り先の並びを順に試す（hexascope の ci/gen.sh と同じ）。
# 取れたら、取れた host を fetched_host に置いて 0 を返す。404・送り直しの後も 429・5xx・時間切れなら、host と code の行を出して
# 次の取り先へ進む。全て落ちたら、最後に答えた host と code を fetch_where に置いて 1 を返す。
# 1 回の要求は上限の秒で切り、送り直しも上限の秒の内で止める（--retry-max-time）。答えない置き場で長く止まらないため。
# 404（ミラーにまだ写っていない）のほかで落ちた取り先は、この run の間はもう聞かない。
skipped_repos=" "
fetch_first() {
  local out=$1 path=$2 max=$3 base where
  shift 3
  fetch_where=
  for base in $repos; do
    case "$skipped_repos" in *" $base "*) continue ;; esac
    # shellcheck disable=SC2086 # CURL_RETRY は旗の並びで、分けて渡す
    if where=$(curl -fsSL $CURL_RETRY --max-time "$max" --retry-max-time "$max" "$@" -o "$out" -w '%{urle.host} %{http_code}' "$base/$path"); then
      fetched_host=${where% *}
      return 0
    fi
    fetch_where=$where
    if [ "${where##* }" = 404 ]; then
      echo "${where% *} で 404。次の取り先へ: $path" >&2
    else
      skipped_repos="$skipped_repos$base "
      echo "${where% *} で ${where##* }。次の取り先へ（この run では、もう ${where% *} に聞かない）: $path" >&2
    fi
  done
  return 1
}
aged="$cache/maven-aged"
mkdir -p "$aged"
for dep in $deps; do
  echo "$dep" | grep -Eqx '[a-zA-Z0-9._-]+:[a-zA-Z0-9._-]+:[0-9][a-zA-Z0-9._-]*' || ng "Maven の依存の形が違う: $dep"
  [ -f "$aged/$dep" ] && continue
  group=${dep%%:*}
  rest=${dep#*:}
  artifact=${rest%%:*}
  version=${rest#*:}
  pom="$(echo "$group" | tr . /)/$artifact/$version/$artifact-$version.pom"
  # 取り損ねた時は、最後に答えた host と code を出す（無いと pipe の終わりで黙って curl の 22 で落ち、何が断ったか分からない。
  # hexascope の main で Maven Central が 429 を返した時がそうだった。t-24ys・台帳 #1327）。
  fetch_first "$work/pom-head" "$pom" "$POM_MAX_TIME" -I ||
    ng "$dep の pom の見出しを取れない（最後に答えた host と code: ${fetch_where:-無し}）"
  modified=$(tr -d '\r' <"$work/pom-head" | sed -n 's/^[Ll]ast-[Mm]odified: //p')
  [ -n "$modified" ] || ng "$dep の公開の時刻を読めない（${fetched_host} の ${pom}）"
  if date -u -d "$modified" +%s >/dev/null 2>&1; then
    published=$(date -u -d "$modified" +%s)
  else
    published=$(LC_ALL=C date -u -j -f '%a, %d %b %Y %H:%M:%S GMT' "$modified" +%s)
  fi
  [ $((now - published)) -ge $MIN_AGE_SECONDS ] || ng "$dep は公開から 2 日たっていない（${modified}）"
  : >"$aged/$dep"
done

# 4. 作る（cli/gen/build で。git は無視する）。client ごとに 1 つの projection にする（typescript-client-codegen は
# projection に 1 つしか置けない）。projection は smithy-build.json に書かず、DEFS から足す（足すのを DEFS の 1 行で済ませる）。
build="$gen/build"
rm -rf "$build"
mkdir -p "$build"
node -e '
const { readFileSync, writeFileSync } = require("node:fs");
const { resolve } = require("node:path");
const [config, out, gen, ...clients] = process.argv.slice(1);
const c = JSON.parse(readFileSync(config, "utf8"));
c.sources = c.sources.map(s => resolve(gen, s));
c.projections = Object.fromEntries(clients.map(x => {
  const [repo, service] = x.split("=");
  return [repo, { plugins: { "typescript-client-codegen": { service, package: `${repo}-client`, packageVersion: "0.0.0", private: true } } }];
}));
writeFileSync(out, JSON.stringify(c, null, 2) + "\n");
' "$gen/smithy-build.json" "$build/smithy-build.json" "$gen" $clients
(cd "$build" && "$smithy" build --quiet --config smithy-build.json --output "$build/smithy" >"$work/smithy.log" 2>&1) || {
  cat "$work/smithy.log" >&2
  ng "smithy build が落ちた"
}

# 5. client ごとに、生成した TS を tsc で build し、入れる物（src・package.json・dist-cjs・dist-types）だけを揃える。
# 生成器が作るほかの物（yarn の script の設定・api-extractor・vitest・test/ の protocol の試験・dist-* を無視する .gitignore）は入れない。
# build は cli/ の中で打つので、tsc（cli/node_modules のバージョン）も client が引く @smithy/* も、roster の lockfile のバージョンになる。
# 生成した package.json には "type" が無い（commonjs）ので、tsc は CJS を書き出し、拡張子の無い import も通る。
bad=0
for pair in $clients; do
  repo=${pair%%=*}
  name="$repo-client"
  made="$build/smithy/$repo/typescript-client-codegen"
  [ -f "$made/package.json" ] && [ -d "$made/src" ] || ng "$name が作られていない（${made}）"
  out="$build/$name"
  mkdir -p "$out"
  cp -R "$made/src" "$out/src"
  cp "$made/package.json" "$out/package.json"
  cat >"$out/tsconfig.json" <<'EOF'
{
  "compilerOptions": {
    "target": "es2022",
    "module": "nodenext",
    "moduleResolution": "nodenext",
    "types": ["node"],
    "strict": true,
    "skipLibCheck": true,
    "rootDir": "src",
    "outDir": "dist-cjs",
    "declaration": true,
    "declarationDir": "dist-types",
    "newLine": "lf"
  },
  "include": ["src"]
}
EOF
  (cd "$out" && "$cli/node_modules/.bin/tsc" -p tsconfig.json) || ng "$name の tsc が落ちた"
  rm "$out/tsconfig.json"
  # client が引く package（生成した package.json の dependencies）は、roster の cli/package.json の dependencies に在るはず
  # （dist-cjs/ は cli/node_modules から引く）。
  missing=$(node -e '
const { readFileSync } = require("node:fs");
const [client, roster] = process.argv.slice(1).map(f => JSON.parse(readFileSync(f, "utf8")));
console.log(Object.keys(client.dependencies ?? {}).filter(d => !(d in (roster.dependencies ?? {}))).join(" "));
' "$out/package.json" "$cli/package.json")
  [ -z "$missing" ] || ng "$name が引く package が cli/package.json の dependencies に無い: $missing"
  dir="$gen/$name"
  if $check; then
    if ! diff -r "$out" "$dir" >"$work/diff.txt"; then
      head -50 "$work/diff.txt" >&2
      echo "NG: cli/gen/$name/ が定義と合わない。cli/gen/gen.sh を流して、作り直した物を commit する" >&2
      bad=1
    else
      echo "cli/gen/$name/ は定義（cli/gen/model/）と合っている"
    fi
  else
    rm -rf "$dir"
    cp -R "$out" "$dir"
    echo "作り直した: cli/gen/$name/"
  fi
done
# DEFS に無い client の folder が残っていないか（行を消した時）。
for dir in "$gen"/*-client; do
  [ -d "$dir" ] || continue
  repo=$(basename "$dir" -client)
  echo "$clients" | grep -q "^$repo=" || { echo "NG: cli/gen/$(basename "$dir")/ は DEFS に無い（消す）" >&2; bad=1; }
done
[ "$bad" = 0 ] || exit 1
