# Gemini BeforeTool hook (Windows) — approve.ps1 과 같은 파일 프로토콜, 답 형식만 Gemini 용으로 바꾼다.
#
# Gemini 설정 파일에는 세션마다 다른 인자를 넣을 수 없다(앱 전용 Gemini 홈의 settings.json 하나를 모든 세션이 같이 쓴다).
# 그래서 승인 폴더는 인자가 아니라 환경변수 PP_GEMINI_APPROVAL_DIR 로 받는다 — Gemini 가 훅에 자기 환경을 물려준다(실측).
# 앱 밖에서 띄운 Gemini(변수 없음)는 묻지 않고 통과시킨다.
#
# 앱 브로커는 Claude 형식(hookSpecificOutput.permissionDecision)으로 답을 쓴다. Gemini 는 최상위
# decision("allow"·"deny")과 reason 을 읽으므로 여기서 옮겨 적는다.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)

function Say([string]$decision, [string]$reason) {
  [Console]::Out.Write((@{ decision = $decision; reason = $reason } | ConvertTo-Json -Compress))
}

$Dir = $env:PP_GEMINI_APPROVAL_DIR
$input_json = [Console]::In.ReadToEnd()
if (-not $Dir) { Say 'allow' '앱 밖 실행'; exit 0 }
New-Item -ItemType Directory -Force -Path $Dir | Out-Null

$id  = "$([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds())-$PID"
$req = Join-Path $Dir "$id.req.json"
$res = Join-Path $Dir "$id.res.json"

[IO.File]::WriteAllText("$req.tmp", $input_json, [Text.UTF8Encoding]::new($false))
Move-Item -LiteralPath "$req.tmp" -Destination $req -Force

for ($i = 0; $i -lt 2800; $i++) {
  if (Test-Path -LiteralPath $res) {
    $answer = [IO.File]::ReadAllText($res, [Text.Encoding]::UTF8) | ConvertFrom-Json
    Remove-Item -LiteralPath $req, $res -Force -ErrorAction SilentlyContinue
    $out = $answer.hookSpecificOutput
    if ($out.permissionDecision -eq 'allow') { Say 'allow' $out.permissionDecisionReason }
    else { Say 'deny' $out.permissionDecisionReason }
    exit 0
  }
  Start-Sleep -Milliseconds 100
}

Remove-Item -LiteralPath $req -Force -ErrorAction SilentlyContinue
Say 'deny' '사용자 응답 대기 시간 초과. 이 작업은 보류되었습니다. 세션을 종료하지 말고, 다른 진행 가능한 작업을 하거나 사용자 지시를 기다리세요.'
