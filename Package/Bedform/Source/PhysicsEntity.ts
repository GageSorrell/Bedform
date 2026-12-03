/**
 * Immutable functional rigid body values and source-solid physical updates.
 *
 * @module bedform/PhysicsEntity
 *
 * @file      PhysicsEntity.ts
 * @author    Gage Sorrell <gage@sorrell.sh>
 * @copyright (c) 2026 Gage Sorrell
 * @license   MIT
 */

export { define, make, isPhysicsEntity, centerOfMass, motion, configure, setPose, setLinearVelocity,
    setAngularVelocity, applyForce, applyTorque, applyImpulse, clearForces, wake, pause, resume, gravityFrom
} from "./Internal/PhysicsBody.js";

export type { PhysicsEntity, Definition, ModelReference, Options, Properties, Update, PointUpdate
} from "./Internal/PhysicsBody.js";

export type { PhysicsError } from "./Internal/PhysicsMath.js";
