/** A critically damped follower of the time scale in log space. A change uses about 1.5 real seconds. */
export function createTimeScaleSmoother() {
  const stiffness = 4.5;
  let rate = 0;
  return (current: number, goal: number, real: number): number => {
    const target = Math.log(goal);
    const offset = Math.log(current) - target;
    const push = (rate + stiffness * offset) * real;
    const decay = Math.exp(-stiffness * real);
    rate = (rate - stiffness * push) * decay;
    const next = (offset + push) * decay;
    if (Math.abs(next) < 2e-3 && Math.abs(rate) < 2e-2) {
      rate = 0;
      return goal;
    }
    return Math.max(1, Math.exp(target + next));
  };
}
