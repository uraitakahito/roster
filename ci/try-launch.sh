#!/usr/bin/env bash
# merge の前の試し: 名指した worktree の roster で、使い捨ての project にメンバーを 1 人起こし、
# 名乗り・状態 wait・メッセージが渡るか・閉じるまでを見る（AI-95。docs の「開発」の「merge の前の試し」）。
#
# 使い方:  ci/try-launch.sh <試す worktree> [cmux|herdr|herdr-default]
#
# 2 つ目の引数は、メンバーを起こす道具（無ければ cmux）。herdr なら、使い捨ての herdr-core を別の session（HC_SESSION）と
# 別の状態の folder で起こし、そこにメンバーを起こす（roster assign --on herdr）。動いている herdr-core と Herdr.app の窓には触れない
# （窓を開かないので、題と待ちの字が窓に出るかは見ない）。終わりに、起こした core を止める。
# herdr-default は、既定を herdr に替えた形: 使い捨ての project の設定に "transport": "herdr" を書き、cmux の居場所で名乗った
# TPM メンバーの側から、--on を付けずに herdr へ起こす。続けて、戻しの 1 行（roster assign --on cmux）で cmux にも 1 人起こせるかを見る。
#
# 打つのは、TPM メンバーの居場所（メンバーの居場所からは打てない。振る・閉じる命令は TPM メンバーの側の命令）。
# 使い捨ての状態で TPM メンバーとして名乗るので、打った居場所の題・色・状態の字を TPM メンバーの物に替える。ほかの terminal では打たない。
# 本物の名簿・台帳・置き場には触れない: 状態は mktemp の folder、project は使い捨ての folder。
# 終わりに、起こしたメンバーを閉じ、作った folder を消す。
#
# 終了コード: 0 = 起こせて、名乗り、状態を出し、メッセージが渡り、閉じられた。1 = どこかで落ちた（どの段かを出す）。2 = 使い方の誤り。
set -u

TOOL=${2:-cmux}
if [ $# -lt 1 ] || [ $# -gt 2 ] || [ ! -x "$1/cli/bin/roster" ] || { [ "${TOOL}" != cmux ] && [ "${TOOL}" != herdr ] && [ "${TOOL}" != herdr-default ]; }; then
  echo "使い方: $0 <試す worktree> [cmux|herdr|herdr-default]（<worktree>/cli/bin/roster が要る）" >&2
  exit 2
fi
WORKTREE=$(cd "$1" && pwd)
ROSTER="${WORKTREE}/cli/bin/roster"
if [ ! -d "${WORKTREE}/cli/node_modules" ]; then
  echo "依存が入っていません: (cd ${WORKTREE}/cli && pnpm install) を先に打つ" >&2
  exit 2
fi

HC=''
if [ "${TOOL}" != cmux ]; then
  HC=$(command -v hc) || {
    echo "hc（herdr-core の CLI）が PATH にありません" >&2
    exit 2
  }
fi

# 使い捨ての project は、試す worktree の親（信頼済みの folder の下の、git の repo でない folder）に作る。
# $TMPDIR の下に作ると、起こしたメンバーが信頼のダイアログで止まる。別の場所にするなら TRY_LAUNCH_PARENT で名指す。
PARENT=${TRY_LAUNCH_PARENT:-$(dirname "${WORKTREE}")}
PROJECT=$(mktemp -d "${PARENT}/try-launch.XXXXXX") || exit 1
BASE=$(mktemp -d) || exit 1
# 状態の folder の名は、メッセージキュー（NATS）の箱の名になる。箱は消されないので、名を 1 つに決めて使い回す。
# 台帳は状態の folder の親の隣（${BASE}/state/ledger）にできる。
STATE="${BASE}/state/try-launch"
mkdir -p "${STATE}"

# 打った居場所の roster の変数（本物の名簿・Key・起こしの id）を抜く。cmux の変数は残す（居場所を作るのに要る）。
for name in $(env | sed -n 's/^\(ROSTER_[A-Z_]*\)=.*/\1/p'); do unset "${name}"; done
export ROSTER_STATE="${STATE}" ROSTER_PROJECT="${PROJECT}"

roster() { (cd "${PROJECT}" && "${ROSTER}" "$@"); }

# herdr の道: 使い捨ての core。session の名と、状態・実行時の folder を分ける（設定の folder は読むだけなので分けない。
# 分けると、$XDG_CONFIG_HOME から決まる Claude Code の設定の在り処も替わり、起こしたメンバーが login していない）。
# data の folder（$XDG_DATA_HOME）も分けない: core の変数は terminal に渡り、起こした claude が、自分の版の置き場をその下と読んで、
# 入口の link（~/.local/bin/claude）を使い捨ての folder へ張り替える。片付けの後は link が切れ、新しい claude がどこからも起きなくなる（台帳 #1668）。
# 分けないので、使い捨ての core は、動いている core と同じ本体の置き場（$XDG_DATA_HOME/herdr-core）を読む。置き場を書き換えるのは hc update だけで、この script は打たない。
# 状態の folder（$XDG_STATE_HOME）は分けたまま terminal に渡り、起こした claude は更新の鍵をほかの session と分け合わない。
# だから、起こした claude には自分を更新させない（DISABLE_AUTOUPDATER=1 を core の環境に足す）。
# 実行時の folder は /tmp の下の短い path にする（socket の path の長さの上限。$TMPDIR の下では越える）。
HC_RUN=''
if [ "${TOOL}" != cmux ]; then
  HC_RUN=$(mktemp -d /tmp/try-launch.XXXXXX) || exit 1
  export HC_SESSION="try$$" XDG_STATE_HOME="${BASE}/hc/state" XDG_RUNTIME_DIR="${HC_RUN}" HERDR_APP_HOME="${BASE}/hc/app" HERDR_TELEMETRY=0
  mkdir -p "${XDG_STATE_HOME}" "${HERDR_APP_HOME}"
fi

KEY=''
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
  # 起こした core を止める（この script が起こした session の物だけ。止めた後は hc を打たない: 打つと core がまた起きる）。
  if [ -n "${HC_RUN}" ]; then
    # 閉じ損ねたメンバーが残らないよう、core を止める前に、起こした居場所を名指して終わらせる（もう無ければ何もしない）。
    if [ -n "${KEY}" ]; then
      "${HC}" kill "$(echo "${KEY}" | tr '[:upper:]' '[:lower:]')" --json >/dev/null 2>&1
      "${HC}" rm "$(echo "${KEY}" | tr '[:upper:]' '[:lower:]')" --json >/dev/null 2>&1
    fi
    "${HC}" server stop --json >/dev/null 2>&1 || echo "⚠ 使い捨ての herdr-core（HC_SESSION=${HC_SESSION}）を止められませんでした" >&2
    rm -rf "${HC_RUN}"
  fi
  rm -rf "${BASE}" "${PROJECT}"
  # claude の入口の link が試しの間に替わっていたら知らせる。戻すのは、今の先が無い時だけ（上で消した使い捨ての folder を指している。
  # そのままだと、新しい claude が起きなくなる。台帳 #1668）。先が在る替わりは、ほかの session の更新かもしれないので戻さない（古い版へ戻すと、その版が後で消える）。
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
    echo "試し: 通った（${TOOL}。${WORKTREE}）"
  else
    echo "試し: 落ちた（${TOOL}。段: ${STEP}。${WORKTREE}）" >&2
  fi
  echo "打った居場所の状態 wait は「作業中: 起動」に、model の字は設定の無い project の既定に替わっています。TPM メンバーは roster wait を打ち直す（model の字は、次に roster hello を打つまでそのまま）。"
  exit "${code}"
}
trap finish EXIT

step() {
  STEP=$1
  echo "── ${STEP}"
}

step '試す commit'
git -C "${WORKTREE}" log -1 --format='%H %s' || exit 1

if [ "${TOOL}" = herdr-default ]; then
  step '使い捨ての project の設定で、既定の道具を herdr にする'
  mkdir -p "${PROJECT}/.claude/roles" || exit 1
  echo '{ "transport": "herdr" }' >"${PROJECT}/.claude/roles/config.jsonc" || exit 1
  cat "${PROJECT}/.claude/roles/config.jsonc"
fi

step 'TPM メンバーの側の名乗り（使い捨ての状態に宛先を書く）'
roster hello || exit 1
echo '（上に「通知のバナー: cmux.json の hook の命令が今の roster の在り処と違います」と出ても、試す worktree の roster で名乗ったための見かけ。直さない）'

ON=()
if [ "${TOOL}" != cmux ]; then
  step '使い捨ての herdr-core を起こす'
  # terminal に渡るのは core の環境なので、打った居場所の変数（cmux の変数・cmux の claude の wrapper の入った PATH）を渡さずに起こす。
  # hc は、core が無ければ初めの命令で起こす。
  env -i HOME="${HOME}" USER="${USER:-}" LOGNAME="${LOGNAME:-}" SHELL="${SHELL:-/bin/zsh}" TERM="${TERM:-xterm-256color}" LANG="${LANG:-en_US.UTF-8}" TMPDIR="${TMPDIR:-/tmp}" \
    PATH="$(dirname "${HC}"):/usr/bin:/bin:/usr/sbin:/sbin" \
    HC_SESSION="${HC_SESSION}" XDG_STATE_HOME="${XDG_STATE_HOME}" XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR}" HERDR_APP_HOME="${HERDR_APP_HOME}" HERDR_TELEMETRY=0 DISABLE_AUTOUPDATER=1 \
    "${HC}" server status --json || exit 1
  echo
  # 途中で切られると片付け（trap）が動かず、この core が残る。その時に止める行を出しておく。
  echo "（途中で切られて、この core が残った時に止める行（Claude Code の中では guard が hc server stop を止めるので、頭の ROSTER_RAW=1 で外す）: ROSTER_RAW=1 HC_SESSION=${HC_SESSION} XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR} hc server stop）"
  [ "${TOOL}" = herdr ] && ON=(--on herdr)
fi

step "メンバーを起こす（${TOOL}。名乗るまで 120 秒待つ）"
KEY=$(roster key) || exit 1
roster assign "${KEY}" --role software-engineer --title 試し --wait 120 ${ON[@]+"${ON[@]}"} || exit 1

step '名簿に、名乗ったメンバーが状態つきで載る'
ROLES=$(roster roles) || exit 1
echo "${ROLES}" | grep "^- ${KEY} " || exit 1
echo "${ROLES}" | grep "^- ${KEY} " | grep -q '作業中' || exit 1
if [ "${TOOL}" != cmux ]; then
  step 'herdr の居場所に、題・印・居場所の label が付いている'
  "${HC}" get "$(echo "${KEY}" | tr '[:upper:]' '[:lower:]')" --json | grep -o '"labels":{[^}]*}' || exit 1
fi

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

step '閉じる'
roster close "${KEY}" || exit 1
if roster roles | grep -q "^- ${KEY} "; then exit 1; fi
KEY=''

if [ "${TOOL}" = herdr-default ]; then
  step '戻しの 1 行: 既定が herdr のまま、--on cmux で cmux に起こす（名乗るまで 120 秒待つ）'
  KEY=$(roster key) || exit 1
  roster assign "${KEY}" --role software-engineer --title 試し --wait 120 --on cmux || exit 1
  ROLES=$(roster roles) || exit 1
  echo "${ROLES}" | grep "^- ${KEY} " | grep 'workspace:' | grep -q '作業中' || exit 1
  step '閉じる（cmux に起こしたメンバー）'
  roster close "${KEY}" || exit 1
  if roster roles | grep -q "^- ${KEY} "; then exit 1; fi
  KEY=''
fi
