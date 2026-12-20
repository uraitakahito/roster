#!/usr/bin/env bash
# merge の前の試し: 名指した worktree の roster で、使い捨ての project にメンバーを 1 人起こし、
# 名乗り・状態 wait・メッセージが渡るか・閉じるまでを見る（AI-95。docs の「開発」の「merge の前の試し」）。
#
# 使い方:  ci/try-launch.sh <試す worktree>
#
# 打つのは、TPM メンバーの居場所（メンバーの居場所からは打てない。振る・閉じる命令は TPM メンバーの側の命令）。
# 使い捨ての状態で TPM メンバーとして名乗るので、打った居場所の題・色・状態の字を TPM メンバーの物に替える。ほかの terminal では打たない。
# 本物の名簿・台帳・置き場には触れない: 状態は mktemp の folder、project は使い捨ての folder。
# 終わりに、起こしたメンバーを閉じ、作った folder を消す。
#
# 終了コード: 0 = 起こせて、名乗り、状態を出し、メッセージが渡り、閉じられた。1 = どこかで落ちた（どの段かを出す）。2 = 使い方の誤り。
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

KEY=''
STEP='準備'
finish() {
  code=$?
  # 落ちた時も、起こしたメンバーを残さない。
  if [ -n "${KEY}" ] && roster roles 2>/dev/null | grep -q "^- ${KEY} "; then
    roster close "${KEY}" >/dev/null 2>&1 || echo "⚠ 起こしたメンバー（${KEY}）を閉じられませんでした。居場所「SWE ${KEY}: 試し」を手で閉じる" >&2
  fi
  rm -rf "${BASE}" "${PROJECT}"
  if [ "${code}" -eq 0 ]; then
    echo "試し: 通った（${WORKTREE}）"
  else
    echo "試し: 落ちた（段: ${STEP}。${WORKTREE}）" >&2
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

step 'TPM メンバーの側の名乗り（使い捨ての状態に宛先を書く）'
roster hello || exit 1
echo '（上に「通知のバナー: cmux.json の hook の命令が今の roster の在り処と違います」と出ても、試す worktree の roster で名乗ったための見かけ。直さない）'

step 'メンバーを起こす（名乗るまで 120 秒待つ）'
KEY=$(roster key) || exit 1
roster assign "${KEY}" --role software-engineer --title 試し --wait 120 || exit 1

step '名簿に、名乗ったメンバーが状態つきで載る'
ROLES=$(roster roles) || exit 1
echo "${ROLES}" | grep "^- ${KEY} " || exit 1
echo "${ROLES}" | grep "^- ${KEY} " | grep -q '作業中' || exit 1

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
