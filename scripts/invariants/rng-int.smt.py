"""
SMT proof (z3, IEEE-754 binary64 with round-to-nearest-even, as JavaScript) that `rng.int(min, max)` in
src/engine/rng.ts never leaves [min, max]:

    int(min, max) = floor(next() * n) + min,   n = max - min + 1,   next() = k / 2^32,  0 <= k < 2^32

1. next() is exact and below 1: k / 2^32 only shifts the exponent, so fl(k / 2^32) = k / 2^32 <= 1 - 2^-32.
2. Rounded multiplication is monotone, so the largest product for a span n is at k = 2^32 - 1, where the exact
   product is n - n * 2^-32.
3. Round-to-nearest gives n or more only if the exact product is within half a step of the binary64 grid below n.
   For n in [2^e, 2^(e+1)) that step is 2^(e-52) (2^(e-53) when n = 2^e). z3 searches every binade e = 0..53 for a
   span where n * 2^-32 <= step / 2; `unsat` for each means none exists, so floor(next() * n) <= n - 1.
   (A bit-blasted binary64 multiplication over all 2^53 spans did not finish in 25 minutes; this is the same claim
   over the grid model of rounding, and scripts/verify-invariants.ts checks the binary64 result at every power of two.)
Run: pip install z3-solver && python3 scripts/invariants/rng-int.smt.py
"""
from fractions import Fraction
from z3 import BitVec, FPSort, FPVal, Int, Not, And, Or, Q, RNE, Solver, fpDiv, fpGEQ, fpLT, fpUnsignedToFP, unsat

D = FPSort(11, 53)

# 1. Every 32-bit k: k / 2^32 is in [0, 1), bit-precise.
k = BitVec('k', 32)
u = fpDiv(RNE(), fpUnsignedToFP(RNE(), k, D), FPVal(2.0 ** 32, D))
s = Solver()
s.add(Not(And(fpGEQ(u, FPVal(0.0, D)), fpLT(u, FPVal(1.0, D)))))
assert s.check() == unsat, s.model()
print('proved: 0 <= next() < 1 for every 32-bit state')

# 3. Per binade: no span whose gap below n (n * 2^-32) fits inside half a grid step.
for e in range(0, 54):
    n = Int('n')
    step_low = Fraction(2) ** (e - 52)
    s = Solver()
    s.add(n >= 2 ** e, n < 2 ** (e + 1), n <= 2 ** 53)
    gap = Q(1, 2 ** 32) * n
    half = Or(And(n == 2 ** e, gap <= Q(step_low.numerator, step_low.denominator * 4)), And(n > 2 ** e, gap <= Q(step_low.numerator, step_low.denominator * 2)))
    s.add(half)
    assert s.check() == unsat, (e, s.model())
print('proved: floor(next() * n) <= n - 1 for every span n in [1, 2^53] (grid model of round-to-nearest)')
