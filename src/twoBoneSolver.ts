import type { IKAngleLimit, IKPoint } from "./model";

interface JointLimit extends IKAngleLimit {
  /** Rest local angle to which the signed limits are relative. */
  restRotation: number;
}

export interface TwoBoneIKInput {
  /** World-space origin and current rotation of the upper bone. */
  root: IKPoint & { rotation: number };
  parentRotation: number;
  /** Local offset from the upper-bone origin to the lower-bone joint. */
  childOffset: IKPoint;
  /** Visible length of the lower bone, whose local direction is +Y. */
  childLength: number;
  currentElbow: IKPoint;
  target: IKPoint;
  pole?: IKPoint | null;
  upperLimit?: JointLimit;
  lowerLimit?: JointLimit;
}

export interface TwoBoneIKSolution {
  upperRotation: number;
  lowerRotation: number;
  elbow: IKPoint;
  end: IKPoint;
}

const TO_RAD = Math.PI / 180;
const TO_DEG = 180 / Math.PI;
const DIRECTION_EPSILON = 1e-12;

/** Nearest signed rotation to an equivalent target angle in the allowed interval. */
function limitRotation(angle: number, limit: JointLimit | undefined): number {
  if (!limit) return angle;
  const offset = angle - limit.restRotation;
  if (offset >= limit.min && offset <= limit.max) return angle;
  const middle = (limit.min + limit.max) / 2;
  const nearest = offset - 360 * Math.round((offset - middle) / 360);
  return limit.restRotation + Math.min(limit.max, Math.max(limit.min, nearest));
}

/** Solve a planar two-bone chain without modifying its lengths or hierarchy. */
export function solveTwoBoneIK(input: TwoBoneIKInput): TwoBoneIKSolution | null {
  const { root, parentRotation, childOffset, childLength, currentElbow, target, pole } = input;
  if (
    !Number.isFinite(root.x) || !Number.isFinite(root.y) || !Number.isFinite(root.rotation) ||
    !Number.isFinite(parentRotation) || !Number.isFinite(currentElbow.x) || !Number.isFinite(currentElbow.y) ||
    (pole && (!Number.isFinite(pole.x) || !Number.isFinite(pole.y)))
  ) return null;
  const upperLength = Math.hypot(childOffset.x, childOffset.y);
  const scale = Math.max(upperLength, childLength);
  if (!Number.isFinite(scale) || upperLength <= 0 || childLength <= 0) return null;
  const upper = upperLength / scale;
  const lower = childLength / scale;
  const maxReach = upper + lower;
  const minReach = Math.abs(upper - lower);
  const offsetAngle = Math.atan2(childOffset.y, childOffset.x);
  const dx = target.x - root.x;
  const dy = target.y - root.y;
  const targetDistance = Math.hypot(dx, dy);
  if (!Number.isFinite(targetDistance)) return null;

  const elbowX = currentElbow.x - root.x;
  const elbowY = currentElbow.y - root.y;
  const elbowAngle = Math.hypot(elbowX, elbowY) / scale > DIRECTION_EPSILON
    ? Math.atan2(elbowY, elbowX)
    : root.rotation * TO_RAD + offsetAngle;
  const direction = targetDistance / scale > DIRECTION_EPSILON ? Math.atan2(dy, dx) : elbowAngle;
  const directionX = Math.cos(direction);
  const directionY = Math.sin(direction);
  const poleSide = pole ? directionX * (pole.y - root.y) - directionY * (pole.x - root.x) : 0;
  const elbowSide = directionX * elbowY - directionY * elbowX;
  const side = Math.abs(poleSide) / scale > DIRECTION_EPSILON ? poleSide : elbowSide;
  const distance = Math.min(maxReach, Math.max(minReach, targetDistance / scale));

  // Half-angle form of the cosine law avoids subtracting nearly equal squared lengths.
  const bend = (side / scale < -DIRECTION_EPSILON ? 2 : -2) * Math.atan2(
    Math.sqrt((maxReach - distance) * (maxReach + distance)),
    Math.sqrt((distance - minReach) * (distance + minReach)),
  );
  const lowerRotation = limitRotation((bend + offsetAngle) * TO_DEG - 90, input.lowerLimit);
  const relative = (lowerRotation + 90) * TO_RAD - offsetAngle;
  const along = upper + lower * Math.cos(relative);
  const across = lower * Math.sin(relative);

  // Lower limits change the shape (and reach). Aim that actual shape at the target,
  // then apply the upper limit and forward-evaluate both joints rather than returning a stale target.
  let upperDirection: number;
  if (Math.hypot(along, across) > DIRECTION_EPSILON) {
    upperDirection = direction - Math.atan2(across, along);
  } else {
    const poleX = pole ? pole.x - root.x : 0;
    const poleY = pole ? pole.y - root.y : 0;
    upperDirection = Math.hypot(poleX, poleY) / scale > DIRECTION_EPSILON
      ? Math.atan2(poleY, poleX)
      : elbowAngle;
  }
  const upperRotation = limitRotation((upperDirection - offsetAngle) * TO_DEG - parentRotation, input.upperLimit);
  const upperWorldAngle = (parentRotation + upperRotation) * TO_RAD;
  const lowerWorldAngle = upperWorldAngle + lowerRotation * TO_RAD;
  const elbow = {
    x: root.x + childOffset.x * Math.cos(upperWorldAngle) - childOffset.y * Math.sin(upperWorldAngle),
    y: root.y + childOffset.x * Math.sin(upperWorldAngle) + childOffset.y * Math.cos(upperWorldAngle),
  };
  const end = {
    x: elbow.x - childLength * Math.sin(lowerWorldAngle),
    y: elbow.y + childLength * Math.cos(lowerWorldAngle),
  };
  return Number.isFinite(upperRotation) && Number.isFinite(lowerRotation) &&
    Number.isFinite(elbow.x) && Number.isFinite(elbow.y) && Number.isFinite(end.x) && Number.isFinite(end.y)
    ? { upperRotation, lowerRotation, elbow, end }
    : null;
}
