# Qualification terminal IPC failure and bounded repair

The first `overload-10-mixed` 300-second cell on baseline
`9c2d2a47b124ec6903135a56ba279e26cb007d42` completed 3,000/3,000 responses, exited 0
and wrote a valid capture summary, but its parent result lacked `closed`. Analysis
correctly returned inconclusive. The original result/capture are unchanged; a summary
is not a substitute for missing domain/resource/loss evidence.

Controlled Node **26.13.0** child-process reproduction used five attempts per size/mode
with 30 ms of parent read backpressure after child startup:

| Terminal mode | 64 KiB received | 256 KiB received | 1 MiB received |
| --- | --- | --- | --- |
| Send then immediate disconnect (baseline) | 5/5 | 0/5 | 0/5 |
| Disconnect from send callback | 5/5 | 5/5 | 5/5 |
| Disconnect after explicit matching parent ACK | 5/5 | 5/5 | 5/5 |

The missing baseline reports were still absent at parent `close`, not merely at `exit`.
At 256 KiB, send returned true and its callback reported no error despite missing parent
receipt. This reproduces a relevant harness mechanism; it does not reconstruct the lost
historical payload or establish any production hub availability cause. Callback-only
success in the control is not a receipt guarantee, so the repair requires an exact ACK.
Private source/results are retained under the maintenance evidence directory
`dec02-reliability/terminal-ipc-repro`.

The child now sends one bounded report envelope and waits up to five seconds for its
random token to be acknowledged. Parent receipt is established in its complete-message
handler; ACK send errors, parent report expiry and a child error exit prevent acceptance.
The existing parent watchdog remains. Tests cover a 1-MiB report under read backpressure,
wrong/missing ACK, disconnect, silent parent wait, clean exit without a report and the
4-MiB report ceiling. A first test attempt itself hung waiting only for Node `close` after
forced parent disconnect although the child had exited; that test process was terminated,
and fixture outcome observation now uses `exit` with a bounded watchdog. Report receipt
still requires the independent ACK exchange.

All 17 terminal/analyzer tests passed after that fixture correction. A three-second
10-RPC/s mixed smoke completed 30/30 with a received/acknowledged terminal report,
exit 0 and valid domain/loss/resource checks. This is smoke evidence, not a replacement
for the failed sustained cell. No production runtime files or acceptance thresholds changed.

## Retained protocol-1 evidence manifest

All rows below used source `9c2d2a47b124ec6903135a56ba279e26cb007d42`, Node26.13.0,
300-second cells, and terminal protocol 1. Result SHA-256 hashes were read from the
unchanged private `dec02-storage-qa/gate-h0lv4irh/sustained` evidence tree. The first six
successful cells are candidates for retention after comparability review; no new run
or final qualification is claimed here.

| Cell | Observed verdict | Result SHA-256 |
| --- | --- | --- |
| coverage-1-mixed | low-load-cell-pass | `43b1adc76728a336a6dd179cb540cded5629761334fba9df97ce563783231f50` |
| coverage-1-transactional | low-load-cell-pass | `8a76a1a0ac88495d7c59ac0e531198d9723ccdef700ae45ddb3b64cedb030b8a` |
| coverage-2-mixed | low-load-cell-pass | `34840ddc0a9fb5efa5d358ba9a0804b72039ccfeaec2042f5bf06e685179b284` |
| coverage-2-transactional | low-load-cell-pass | `1ffd495d1929f8fb58771516f1dd922be9a52aef75ee56601fff4846125a9fb2` |
| overload-5-mixed | overload-safety-only | `525101007f0b5139f6aaec5ea49b44a2a9c6041d02b108874d999eb196360a12` |
| overload-5-transactional | overload-safety-only | `3312784a50cc1b7e9aa85b2928476dcb378d133e6f7af1574d4ac4f20f748567` |
| overload-10-mixed | inconclusive; missing terminal report | `6ecf9c7aa4a12dff7d40ecdb2bafa6509045082a7da8ced618282b70aa150558` |
