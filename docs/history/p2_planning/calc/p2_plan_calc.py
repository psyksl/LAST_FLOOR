# LAST FLOOR P2_PLAN v1.0(승인 대기) 검산용. v0.1 검산에 6절(순한 비교안)과 W4 배율을 더했다. 실행: python3 p2_plan_calc.py
# 게임 코드가 아니다. 문서에 적은 수치가 서로 맞는지 확인하는 계산이다.
import math, random

TICK = 60
print("== 1. 피해 임계 (공격력 카드 0~3장, 기본 대비 가산 15%) ==")
modes = {"일반": [110], "회전": [65, 65, 65, 65], "관통": [75, 70, 65, 60]}
hp = {"고속": 60, "일반적": 100, "중장갑": 250}
for n in range(4):
    mult = 1 + 0.15 * n
    row = []
    for m, seq in modes.items():
        lead = seq[0] * mult
        last = seq[-1] * mult
        shots = {k: math.ceil(v / lead - 1e-9) for k, v in hp.items()}
        row.append(f"{m} 선두 {lead:.2f}/말단 {last:.2f} 발수(고속/일반/중장갑)={shots['고속']}/{shots['일반적']}/{shots['중장갑']}")
    print(f"카드 {n}장 x{mult:.2f}: " + " | ".join(row))
print("관통 카드 3장 대상별:", [round(d * 1.45, 2) for d in modes["관통"]])

print("\n== 2. 채취 완료 허용 오차 (이동 속도 카드) ==")
harvest_ticks = math.ceil(0.18 * TICK - 1e-9)
for sp in (4.5, 4.95, 5.4):
    move = harvest_ticks * sp / TICK
    tol = min(1.10, move + 0.075)
    guard = 1.6 * sp / 4.5
    print(f"속도 {sp}: 채취 {harvest_ticks}틱 이동 {move:.4f}칸, 허용오차 {tol:.4f}, 전방보호 {guard:.3f}칸, 유예 이동 {sp*0.10:.3f}칸(<=0.8), 고속 적과의 차 {sp-4.0:.2f}칸/초")

print("\n== 3. 웨이브 구성과 XP ==")
waves = [
    ("W1", 5, 35, 1.6, {"일반": 19}),
    ("W2", 43, 78, 1.3, {"일반": 17, "고속": 10}),
    ("W3", 86, 126, 1.2, {"일반": 19, "고속": 11, "중장갑": 4}),
    ("W4", 134, 176, 1.05, {"일반": 20, "고속": 13, "중장갑": 7}),
]
XP = {"일반": 3, "고속": 2, "중장갑": 8}
SHOTS = {"일반": 1, "고속": 1, "중장갑": 3}
need = [24, 36, 54, 72, 96, 120]
cum = [sum(need[:i + 1]) for i in range(len(need))]
print("레벨업 누적 XP:", cum)
rng = random.Random(20261215)
events = []
tot = {"일반": 0, "고속": 0, "중장갑": 0}
for name, t0, t1, iv, comp in waves:
    n = 0
    t = t0
    while t < t1 - 1e-9:
        n += 1
        t += iv
    assert n == sum(comp.values()), (name, n, sum(comp.values()))
    bag = [k for k, c in comp.items() for _ in range(c)]
    rng.shuffle(bag)
    xp = sum(XP[k] * c for k, c in comp.items())
    shots = sum(SHOTS[k] * c for k, c in comp.items())
    dur = t1 - t0
    print(f"{name} {t0}~{t1}s 간격 {iv}s 등장 {n} {comp} XP {xp} 일반 모드 최소 투척 {shots} (초당 {shots/dur:.2f}발, 분당 등장 {n/dur*60:.1f})")
    for i, k in enumerate(bag):
        events.append((t0 + i * iv, k))
        tot[k] += 1
print("참고: p1-b2 사용자 실측 투척 59발/71.4초 = 초당 0.83발, 56발/75.5초 = 초당 0.74발")
print("합계:", tot, "총", sum(tot.values()), "총 XP", sum(XP[k] * c for k, c in tot.items()),
      "일반 모드 최소 투척", sum(SHOTS[k] * c for k, c in tot.items()))

def levels(lag, kill_ratio, seed=1):
    r = random.Random(seed)
    xs = []
    for t, k in events:
        if r.random() <= kill_ratio:
            xs.append((t + lag[k], XP[k]))
    xs.sort()
    acc = 0; out = []; li = 0
    for t, x in xs:
        if t > 180: break
        acc += x
        while li < len(cum) and acc >= cum[li]:
            out.append(round(t, 1)); li += 1
    return out, acc
for label, lag, kr in (("전부 처치, 등장 3초 뒤(중장갑 7초)", {"일반": 3, "고속": 3, "중장갑": 7}, 1.0),
                       ("85% 처치, 등장 5초 뒤(중장갑 10초)", {"일반": 5, "고속": 5, "중장갑": 10}, 0.85),
                       ("70% 처치, 등장 6초 뒤(중장갑 12초)", {"일반": 6, "고속": 6, "중장갑": 12}, 0.70)):
    res = [levels(lag, kr, s) for s in range(200)]
    n_levels = sorted(len(o) for o, _ in res)
    med = res[0][0]
    print(f"{label}: 레벨업 횟수 중앙 {n_levels[len(n_levels)//2]} (최소 {n_levels[0]}, 최대 {n_levels[-1]}), 예시 시각 {med}")

print("\n== 4. 파편 경제 ==")
for cost in (27, 24, 21, 18):
    print(f"제작비 {cost}: 이론 최대 환원율 {9/cost*100:.1f}% (발판 1장 -> {9/cost:.3f}장)")
for throws in (150, 180):
    for rec in (1.0, 0.6, 0.4):
        made = int(throws * 9 * rec // 27)
        print(f"투척 {throws}발, 회수율 {int(rec*100)}%: 누적 제작 {made}장, 바닥 순소모 최소 {throws-made}칸 -> 남는 바닥 {400-(throws-made)}/400")
print("무작위 복구 1회 최대 8칸. 180초 레벨업 5회 모두 골라도 최대 40칸(초기 400의 10%)")

print("\n== 5. 회복 ==")
for mh in (100, 120, 140):
    print(f"최대 HP {mh}: 기본 회복 {mh*0.2:.0f}, 긴급 치료 {mh*0.7:.0f}, 추락 피해 {mh*0.35:.0f}")

print("\n== 6. v1.0 추가: 부담 배율과 순한 비교안(승인 전에는 쓰지 않음) ==")
print(f"W4 필요 투척 1.29발/초는 p1-b2 실측의 {54/42/0.83:.2f}~{54/42/0.74:.2f}배 (전원 처치, 명중 100%, 일반 공격만, 무강화 가정)")
mild = [
    ("W1", 5, 35, 1.6, {"일반": 19}),
    ("W2", 43, 78, 1.3, {"일반": 17, "고속": 10}),
    ("W3", 86, 126, 1.3, {"일반": 17, "고속": 11, "중장갑": 3}),
    ("W4", 134, 176, 1.2, {"일반": 18, "고속": 12, "중장갑": 5}),
]
tot_n = 0; tot_xp = 0; tot_s = 0
for name, t0, t1, iv, comp in mild:
    n = 0; t = t0
    while t < t1 - 1e-9:
        n += 1; t += iv
    assert n == sum(comp.values()), (name, n, sum(comp.values()))
    xp = sum(XP[k] * c for k, c in comp.items()); shots = sum(SHOTS[k] * c for k, c in comp.items())
    tot_n += n; tot_xp += xp; tot_s += shots
    print(f"순한 안 {name}: 간격 {iv}s 등장 {n} {comp} XP {xp} 최소 투척 {shots} (초당 {shots/(t1-t0):.2f}발)")
print(f"순한 안 합계: {tot_n}마리, XP {tot_xp}, 최소 투척 {tot_s}. 레벨업 최대 {sum(1 for c in cum if tot_xp >= c)}회")
print(f"기본 표: 총 XP 381 -> 레벨업 최대 {sum(1 for c in cum if 381 >= c)}회 (6번째는 누적 402 필요)")
