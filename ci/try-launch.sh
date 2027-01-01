#!/usr/bin/env bash
# merge の前の試し: 名指した worktree の roster で、使い捨ての project にメンバーを 1 人起こし、
# 名乗り・状態 wait・メッセージが渡るか・閉じるまでを見る（AI-95。docs の「開発」の「merge の前の試し」）。
# 途中で、2 つ目の使い捨ての project に同じ Key のメンバーを並べて起こし、そちらを閉じても初めのメンバーが残る事も見る（t-tyfr。台帳 #1792）。
#
# 使い方:  ci/try-launch.sh <試す worktree>
#
# 使い捨ての herdr-core を別の session（HC_SESSION）と別の状態の folder で起こし、そこに TPM メンバーの側の居場所（名乗るだけの terminal）と
# メンバーを起こす。動いている herdr-core と Herdr.app の窓には触れない（窓を開かないので、題と待ちの字が窓に出るかは見ない）。
# 終わりに、起こした core を止める。
#
# 打つのは、TPM メンバーの居場所（メンバーの居場所からは打てない。振る・閉じる命令は TPM メンバーの側の命令）。
# 打った居場所の herdr の印（HC_TERMINAL_ID など）は外し、使い捨ての core に作った terminal を TPM メンバーの側の居場所にして名乗る
# （打った居場所の題・状態の字は替えない）。
# 本物の名簿・台帳・置き場には触れない: 状態は mktemp の folder、project は使い捨ての folder。
# 終わりに、起こしたメンバーを閉じ、作った folder を消す。
#
# 終了コード: 0 = 起こせて、名乗り、状態を出し、メッセージが渡り、同じ Key を 2 つの project で並べて起こせ、閉じられた。1 = どこかで落ちた（どの段かを出す）。2 = 使い方の誤り。
set -u

if [ $# -ne 1 ] || [ ! -x "$1/cli/bin/roster" ]; then
  echo "使い方: $0 <試す worktree>（<worktree>/cli/bin/roster が要る）" >&2
  exit 2
fi
WORKTREE=$(cd "$1" && pwd)
ROSTER="${WORKTREE}/cli/bin/roster"
if [ ! -d "${WORKTREE}/cli/node_modules" ]; then
  echo "依存が入っていません: (cd ${WORKTREE}/cli && pnpm install) を先に打つ" >&2
  exit 2
fi

HC=$(command -v hc) || {
  echo "hc（herdr-core の CLI）が PATH にありません" >&2
  exit 2
}

# 使い捨ての project は、試す worktree の親（信頼済みの folder の下の、git の repo でない folder）に作る。
# $TMPDIR の下に作ると、起こしたメンバーが信頼のダイアログで止まる。別の場所にするなら TRY_LAUNCH_PARENT で名指す。
PARENT=${TRY_LAUNCH_PARENT:-$(dirname "${WORKTREE}")}
PROJECT=$(mktemp -d "${PARENT}/try-launch.XXXXXX") || exit 1
# 2 つ目の project（同じ core で、同じ Key のメンバーを並べて起こす）。folder の名を、初めの project と違う物にする（居場所の名の頭になる）。
PROJECT2=$(mktemp -d "${PARENT}/try-other.XXXXXX") || exit 1
BASE=$(mktemp -d) || exit 1
# 状態の folder の名は、メッセージキュー（NATS）の箱の名になる。箱は消されないので、名を 1 つに決めて使い回す。
# 台帳は状態の folder の親の隣（${BASE}/state/ledger）にできる。
STATE="${BASE}/state/try-launch"
# 2 つ目の project の状態の folder（名の終わりが違うので、メッセージキューの箱も分かれる）。
STATE2="${BASE}/state/try-other"
mkdir -p "${STATE}" "${STATE2}"

# 打った居場所の roster の変数（本物の名簿・Key・起こしの id）と、herdr の印（HC_TERMINAL_ID・HC_TERMINAL_SOCKET・HC_SCOPE など）を抜く。
# herdr の印を残すと、この先の hc が、使い捨ての core でなく、打った居場所の core（動いている本物）に届きうる。
for name in $(env | sed -n 's/^\(ROSTER_[A-Z_]*\)=.*/\1/p; s/^\(HC_[A-Z_]*\)=.*/\1/p'); do unset "${name}"; done
export ROSTER_STATE="${STATE}" ROSTER_PROJECT="${PROJECT}"
# TPM 側の行の Key と役（roster start が渡す物と同じ。t-wr54 から、TPM メンバーの roster hello はこの 2 つが無いと名乗らない）。
# 起こすメンバーには roster run-role が自分の Key と役を渡すので、ここの値は届かない。
export ROSTER_KEY=tpm ROSTER_ROLE=tpm

roster() { (cd "${PROJECT}" && "${ROSTER}" "$@"); }
# 2 つ目の project の roster（状態と project だけを替える。core と TPM メンバーの側の居場所は同じ）。
roster2() { (cd "${PROJECT2}" && ROSTER_STATE="${STATE2}" ROSTER_PROJECT="${PROJECT2}" "${ROSTER}" "$@"); }
# 名簿の行（roster roles の出力）から、その Key のメンバーの居場所の名（宛先 herdr:<名> の名）を引く。名は roster が決めるので、ここで作り直さない。
name_in() { echo "$1" | sed -n "s/^- ${KEY} .*herdr:\([a-z0-9_-]*\).*/\1/p" | head -1; }

# 使い捨ての core。session の名と、状態・実行時の folder を分ける（設定の folder は読むだけなので分けない。
# 分けると、$XDG_CONFIG_HOME から決まる Claude Code の設定の在り処も替わり、起こしたメンバーが login していない）。
# data の folder（$XDG_DATA_HOME）も分けない: core の変数は terminal に渡り、起こした claude が、自分のバージョンの置き場をその下と読んで、
# 入口の link（~/.local/bin/claude）を使い捨ての folder へ張り替える。片付けの後は link が切れ、新しい claude がどこからも起きなくなる（台帳 #1668）。
# 分けないので、使い捨ての core は、動いている core と同じ本体の置き場（$XDG_DATA_HOME/herdr-core）を読む。置き場を書き換えるのは hc update だけで、この script は打たない。
# 状態の folder（$XDG_STATE_HOME）は分けたまま terminal に渡り、起こした claude は更新の鍵をほかの session と分け合わない。
# だから、起こした claude には自分を更新させない（DISABLE_AUTOUPDATER=1 を core の環境に足す）。
# 実行時の folder は /tmp の下の短い path にする（socket の path の長さの上限。$TMPDIR の下では越える）。
HC_RUN=$(mktemp -d /tmp/try-launch.XXXXXX) || exit 1
export HC_SESSION="try$$" XDG_STATE_HOME="${BASE}/hc/state" XDG_RUNTIME_DIR="${HC_RUN}" HERDR_APP_HOME="${BASE}/hc/app" HERDR_TELEMETRY=0
mkdir -p "${XDG_STATE_HOME}" "${HERDR_APP_HOME}"
# TPM メンバーの側の居場所にする terminal の名（使い捨ての core の中）。
SENDER_NAME='try-tpm'

KEY=''
# 起こしたメンバーの居場所の名（片付けで、名指して終わらせる）。
NAME=''
NAME2=''
STEP='準備'
# claude の入口の link の今の先（link でなければ空。片付けで見比べる）。
CLAUDE_LINK="${HOME}/.local/bin/claude"
CLAUDE_LINK_WAS=$(readlink "${CLAUDE_LINK}" 2>/dev/null || true)
finish() {
  code=$?
  # 落ちた時も、起こしたメンバーを残さない。
  if [ -n "${KEY}" ] && roster roles 2>/dev/null | grep -q "^- ${KEY} "; then
    roster close "${KEY}" >/dev/null 2>&1 || echo "⚠ 起こしたメンバー（${KEY}）を閉じられませんでした。居場所「SWE ${KEY}: 試し」を手で閉じる" >&2
  fi
  if [ -n "${KEY}" ] && roster2 roles 2>/dev/null | grep -q "^- ${KEY} "; then
    roster2 close "${KEY}" >/dev/null 2>&1 || echo "⚠ 2 つ目の project に起こしたメンバー（${KEY}）を閉じられませんでした。居場所「SWE ${KEY}: 試し 2」を手で閉じる" >&2
  fi
  # 起こした core を止める（この script が起こした session の物だけ。止めた後は hc を打たない: 打つと core がまた起きる）。
  # 閉じ損ねたメンバーと TPM メンバーの側の terminal が残らないよう、core を止める前に、名指して終わらせる（もう無ければ何もしない）。
  for name in ${NAME:+"${NAME}"} ${NAME2:+"${NAME2}"} "${SENDER_NAME}"; do
    "${HC}" kill "${name}" --json >/dev/null 2>&1
    "${HC}" rm "${name}" --json >/dev/null 2>&1
  done
  "${HC}" server stop --json >/dev/null 2>&1 || echo "⚠ 使い捨ての herdr-core（HC_SESSION=${HC_SESSION}）を止められませんでした" >&2
  rm -rf "${HC_RUN}"
  rm -rf "${BASE}" "${PROJECT}" "${PROJECT2}"
  # claude の入口の link が試しの間に替わっていたら知らせる。戻すのは、今の先が無い時だけ（上で消した使い捨ての folder を指している。
  # そのままだと、新しい claude が起きなくなる。台帳 #1668）。先が在る替わりは、ほかの session の更新かもしれないので戻さない（古いバージョンへ戻すと、そのバージョンが後で消える）。
  link_now=$(readlink "${CLAUDE_LINK}" 2>/dev/null || true)
  if [ -n "${CLAUDE_LINK_WAS}" ] && [ "${link_now}" != "${CLAUDE_LINK_WAS}" ]; then
    if [ -e "${CLAUDE_LINK}" ]; then
      echo "（試しの間に ${CLAUDE_LINK} の先が替わりました: ${CLAUDE_LINK_WAS} → ${link_now}。先は在るので戻しません（ほかの session の更新かもしれない））"
    else
      echo "⚠ ${CLAUDE_LINK} の先（${link_now:-無し}）がありません。試しの前の先（${CLAUDE_LINK_WAS}）へ戻します" >&2
      ln -sfn "${CLAUDE_LINK_WAS}" "${CLAUDE_LINK}" || echo "⚠ 戻せませんでした。手で戻す: ln -sfn '${CLAUDE_LINK_WAS}' '${CLAUDE_LINK}'" >&2
      [ -e "${CLAUDE_LINK}" ] || echo "⚠ 戻した先もありません。claude を入れ直す要があります" >&2
      [ "${code}" -eq 0 ] && code=1 && STEP='claude の入口の link が切れた'
    fi
  fi
  if [ "${code}" -eq 0 ]; then
    echo "試し: 通った（${WORKTREE}）"
  else
    echo "試し: 落ちた（段: ${STEP}。${WORKTREE}）" >&2
  fi
  exit "${code}"
}
trap finish EXIT

step() {
  STEP=$1
  echo "── ${STEP}"
}

step '試す commit'
git -C "${WORKTREE}" log -1 --format='%H %s' || exit 1

step '使い捨ての herdr-core を起こす'
# terminal に渡るのは core の環境なので、打った居場所の変数（roster・Claude Code・端末の変数）を渡さずに起こす。
# hc は、core が無ければ初めの命令で起こす。
env -i HOME="${HOME}" USER="${USER:-}" LOGNAME="${LOGNAME:-}" SHELL="${SHELL:-/bin/zsh}" TERM="${TERM:-xterm-256color}" LANG="${LANG:-en_US.UTF-8}" TMPDIR="${TMPDIR:-/tmp}" \
  PATH="$(dirname "${HC}"):/usr/bin:/bin:/usr/sbin:/sbin" \
  HC_SESSION="${HC_SESSION}" XDG_STATE_HOME="${XDG_STATE_HOME}" XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR}" HERDR_APP_HOME="${HERDR_APP_HOME}" HERDR_TELEMETRY=0 DISABLE_AUTOUPDATER=1 \
  "${HC}" server status --json || exit 1
echo
# 途中で切られると片付け（trap）が動かず、この core が残る。その時に止める行を出しておく。
echo "（途中で切られて、この core が残った時に止める行（Claude Code の中では guard が hc server stop を止めるので、頭の ROSTER_RAW=1 で外す）: ROSTER_RAW=1 HC_SESSION=${HC_SESSION} XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR} hc server stop）"

step 'TPM メンバーの側の居場所を、使い捨ての core に作る（名乗るだけの terminal）'
"${HC}" run --bg --json --no-parent --name "${SENDER_NAME}" --cwd "${PROJECT}" -- /bin/sh -c 'sleep 3600' >/dev/null || exit 1
HC_TERMINAL_ID=$("${HC}" get "${SENDER_NAME}" --json | grep -o '"address":"[^"]*"' | head -1 | cut -d'"' -f4)
[ -n "${HC_TERMINAL_ID}" ] || exit 1
export HC_TERMINAL_ID
echo "TPM メンバーの側の居場所: herdr:${SENDER_NAME}（${HC_SESSION}/${HC_TERMINAL_ID}）"

step 'TPM メンバーの側の名乗り（使い捨ての状態に宛先を書く）'
roster hello || exit 1

step 'メンバーを起こす（名乗るまで 120 秒待つ）'
# Key は、名簿に無い前の形の t- を script の中で作る（roster key は t-ga44 から --title で local-issues にローカルの課題を作るので、
# 使うと本物の 8811 に課題が残る。roster assign は前の形の t- を今どおり受ける）。
KEY="t-$(LC_ALL=C tr -dc 'a-z0-9' </dev/urandom | head -c 4)"
roster assign "${KEY}" --role software-engineer --title 試し --wait 120 || exit 1

step '名簿に、名乗ったメンバーが状態つきで載る'
ROLES=$(roster roles) || exit 1
echo "${ROLES}" | grep "^- ${KEY} " || exit 1
echo "${ROLES}" | grep "^- ${KEY} " | grep -q '作業中' || exit 1
step 'herdr の居場所に、題・印・居場所の label が付いている'
NAME=$(name_in "${ROLES}")
[ -n "${NAME}" ] || exit 1
"${HC}" get "${NAME}" --json | grep -o '"labels":{[^}]*}' || exit 1

step '起こしたメンバーが、状態 wait を出した（状態の移りの記録）'
grep -c "\"by\":\"${KEY}\"" "${STATE}/waits.jsonl" || exit 1

step 'メッセージを送り、起こしたメンバーに渡る（120 秒まで待つ）'
# 渡したかは、メンバーの hook が書く渡した記録（delivered.jsonl）で見る。命令の結果に出しただけの行（when が output）は数えない。
NOTE='試しのメッセージです。返事も作業も要りません。何もせずに手を止めてください。'
# 送る前の検査が、まだ渡っていない自分宛ての物で 1 度止めることがあるので、止まったら 1 度だけ打ち直す。
roster notify "${KEY}" "${NOTE}" --no-reply || roster notify "${KEY}" "${NOTE}" --no-reply || exit 1
# 受け手の名は、castlist を持たない project（この試し）では Key だけ、持つ project では <Key>__<起こしの id>。どちらにも当てる。
handed() { grep -E "\"to\":\"${KEY}(__[^\"]*)?\"" "${STATE}/delivered.jsonl" 2>/dev/null | grep -v '"when":"output"'; }
for _ in $(seq 60); do
  if handed >/dev/null; then break; fi
  sleep 2
done
handed || exit 1

step '2 つ目の project で、同じ Key のメンバーを並べて起こす（名乗りは待たない。居場所の名が違う）'
# 同じ core・同じ Key。名に project の名が入っていなければ、ここで「同じ名の居場所がもう動いています」と断られる。
roster2 hello || exit 1
roster2 assign "${KEY}" --role software-engineer --title '試し 2' --wait 0 || exit 1
NAME2=$(name_in "$(roster2 roles)")
echo "初めの project の居場所: herdr:${NAME} ／ 2 つ目の project の居場所: herdr:${NAME2}"
[ -n "${NAME2}" ] && [ "${NAME2}" != "${NAME}" ] || exit 1
# 初めのメンバーの core の番号（閉じた後に、同じ番号で生きている事を見る）。
seat_of() { "${HC}" get "$1" --json | grep -o '"address":"[^"]*"' | head -1 | cut -d'"' -f4; }
live() { "${HC}" get "$1" --json | grep -q '"state":"live"'; }
# その名の居場所が、もう無いと確かめられたか（終わった terminal か、hc が「無い」と答えた時だけ。hc が答えない時は、無いと決めない）。
gone() {
  local out
  if out=$("${HC}" get "$1" --json 2>&1); then
    echo "${out}" | grep -q '"state": *"finished"'
  else
    echo "${out}" | grep -Eq '"kind": *"not_found"'
  fi
}
SEAT=$(seat_of "${NAME}")
[ -n "${SEAT}" ] && live "${NAME}" && live "${NAME2}" || exit 1

step '2 つ目の project のメンバーを閉じても、初めの project のメンバーは同じ居場所で生きている'
roster2 close "${KEY}" || exit 1
ROLES2=$(roster2 roles) || exit 1
if echo "${ROLES2}" | grep -q "^- ${KEY} "; then exit 1; fi
gone "${NAME2}" || exit 1
NAME2=''
live "${NAME}" || exit 1
[ "$(seat_of "${NAME}")" = "${SEAT}" ] || exit 1
ROLES=$(roster roles) || exit 1
echo "${ROLES}" | grep "^- ${KEY} " | grep -q "herdr:${NAME}（" || exit 1

step '閉じる'
roster close "${KEY}" || exit 1
ROLES=$(roster roles) || exit 1
if echo "${ROLES}" | grep -q "^- ${KEY} "; then exit 1; fi
KEY=''
