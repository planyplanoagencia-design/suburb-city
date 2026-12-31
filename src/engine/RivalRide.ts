import type { BoxCollider, SafeZoneState, WalkableSurface } from '../types/game';
import type { BotEntity, BotManager } from './BotManager';
import type { DrivableVehicle, Pilot, VehicleSystem } from './VehicleSystem';

const FIRST_RIDE = 28;
const NEXT_RIDE = 35;
/** Suben cuando nadie los tiene cerca: así no aparecen de golpe sobre el vehículo */
const QUIET = 24;

/** Una pareja de rivales en vehículo: uno maneja alrededor de la cuadra y el otro dispara. La mueve un solo celular por sala. */
export class RivalRide {
  private v: DrivableVehicle | null = null;
  private crew: BotEntity[] = [];
  private pilot: Pilot = { leg: 0, stuck: 0, reverse: 0 };
  private wait = FIRST_RIDE;
  private sendIn = 0;
  private colliders: BoxCollider[] = [];
  private surfaces: WalkableSurface[] = [];

  constructor(
    private readonly bots: BotManager,
    private readonly vehicles: VehicleSystem,
    /** Cuenta a la sala dónde va el vehículo; sin sala no hace nada */
    private readonly share: (index: number, on: boolean) => void,
  ) {}

  /** Partida nueva, o ahora los rivales los mueve otro celular */
  public reset(): void {
    for (const b of this.crew) b.ride = null;
    this.v = null;
    this.crew = [];
    this.wait = FIRST_RIDE;
  }

  public update(
    dt: number, zone: SafeZoneState, people: ReadonlyArray<{ x: number; z: number }>, colliders: BoxCollider[], surfaces: WalkableSurface[],
  ): void {
    this.colliders = colliders;
    this.surfaces = surfaces;
    if (this.v) {
      const v = this.v;
      v.rival = true;
      v.driver = 'rival';
      const outside = Math.hypot(v.pos.x - zone.centerX, v.pos.z - zone.centerZ) > zone.currentRadius - 3;
      if (outside || this.crew.some((b) => !b.alive)) return this.eject();
      this.vehicles.driveRival(v, this.pilot, dt, colliders, surfaces);
      this.sendIn -= dt;
      if (this.sendIn <= 0) {
        this.sendIn = 0.1;
        this.share(this.vehicles.indexOf(v), true);
      }
      return;
    }
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = 3;
    // Quien llevaba este papel se fue de la sala: el vehículo queda libre
    const orphan = this.vehicles.rivalVehicle();
    if (orphan) {
      orphan.rival = false;
      orphan.driver = '';
      this.share(this.vehicles.indexOf(orphan), false);
      return;
    }
    const far = (p: { x: number; z: number }) => people.every((q) => Math.hypot(q.x - p.x, q.z - p.z) > QUIET);
    const v = this.vehicles.freeFor(
      (p) => far(p) && Math.hypot(p.x - zone.centerX, p.z - zone.centerZ) < zone.currentRadius - 12 && Math.hypot(p.x - zone.nextX, p.z - zone.nextZ) < zone.targetRadius,
    );
    if (!v) return;
    const crew = this.bots.idleRivals(v.pos, 2, far);
    if (crew.length < 2) return;
    this.v = v;
    this.crew = crew;
    v.rival = true;
    v.driver = 'rival';
    crew.forEach((b, i) => {
      b.ride = v;
      b.atWheel = i === 0;
    });
    this.pilot = { leg: this.vehicles.nearestLeg(v), stuck: 0, reverse: 0 };
  }

  /** Bajan ilesos: les tumbaron el vehículo `index`, cayó uno de los dos o la zona los alcanza */
  public eject(index = -1): void {
    const v = this.v;
    if (!v || (index >= 0 && this.vehicles.indexOf(v) !== index)) return;
    this.v = null;
    this.wait = NEXT_RIDE;
    this.bots.dropCrew(v, this.colliders, this.surfaces);
    this.crew = [];
    v.rival = false;
    v.driver = '';
    v.speed = 0;
    v.netPos.copy(v.pos);
    v.netRot = v.rotY;
    this.share(this.vehicles.indexOf(v), false);
  }
}
