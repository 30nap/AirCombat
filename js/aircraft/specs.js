// Flight data for every flyable aircraft. SI units throughout.
export const AIRCRAFT = [
  {
    id: 'kestrel', name: 'VF-16 Kestrel', role: 'Light multirole fighter', category: 'combat',
    blurb: 'Fly-by-wire, single engine with afterburner. Turns hardest around 350 kt.',
    type: 'jet', mass: 9500, wingArea: 28, thrust: 79000, abThrust: 131000, lapse: 0.0004,
    cl0: 0.06, clMax: 1.5, aStall: 0.34, alphaMax: 0.31, cd0: 0.020, kInd: 0.11, flapCl: 0.35,
    rollRate: 4.4, pitchRate: 1.35, yawRate: 0.55, gLimit: 9, vRef: 135, fbw: true, maxSink: 7,
    stats: { speed: 0.9, agility: 0.95, climb: 0.9, ease: 0.6 }, topSpeed: 'Mach 1.6', startSpeed: 190,
  },
  {
    id: 'zmey', name: 'SK-27 Zmey', role: 'Heavy air-superiority fighter', category: 'combat',
    blurb: 'Twin engines and a lot of wing. Fastest thing here, but heavy on the stick.',
    type: 'jet', mass: 21000, wingArea: 62, thrust: 150000, abThrust: 246000, lapse: 0.0004,
    cl0: 0.06, clMax: 1.6, aStall: 0.38, alphaMax: 0.36, cd0: 0.021, kInd: 0.10, flapCl: 0.35,
    rollRate: 3.3, pitchRate: 1.2, yawRate: 0.5, gLimit: 9, vRef: 135, fbw: true, maxSink: 7,
    stats: { speed: 1.0, agility: 0.8, climb: 1.0, ease: 0.5 }, topSpeed: 'Mach 1.8', startSpeed: 200,
  },
  {
    id: 'boar', name: 'A-9 Boar', role: 'Ground-attack aircraft', category: 'combat',
    blurb: 'Straight wing, two turbofans on the back. Slow, steady and happy close to the ground.',
    type: 'jet', mass: 13500, wingArea: 47, thrust: 82000, abThrust: 0, lapse: 0.0024,
    cl0: 0.22, clMax: 1.75, aStall: 0.30, alphaMax: 0.32, cd0: 0.032, kInd: 0.065, flapCl: 0.6,
    rollRate: 2.1, pitchRate: 0.95, yawRate: 0.5, gLimit: 7.3, vRef: 90, fbw: false, maxSink: 8,
    stats: { speed: 0.4, agility: 0.5, climb: 0.4, ease: 0.7 }, topSpeed: '380 kt', startSpeed: 130,
  },
  {
    id: 'stallion', name: 'Stallion Mk IV', role: 'Piston-engine warbird', category: 'combat',
    blurb: 'Polished aluminium, a V-12 and a tail wheel. No computers between you and the wing.',
    type: 'prop', mass: 4100, wingArea: 21.6, power: 1350000, propEff: 0.82, staticThrust: 15500,
    cl0: 0.2, clMax: 1.5, aStall: 0.28, alphaMax: 0.31, cd0: 0.021, kInd: 0.062, flapCl: 0.6,
    rollRate: 2.5, pitchRate: 1.1, yawRate: 0.6, gLimit: 8, vRef: 75, fbw: false, maxSink: 6,
    stats: { speed: 0.35, agility: 0.7, climb: 0.45, ease: 0.5 }, topSpeed: '300 kt', startSpeed: 110,
  },
  {
    id: 'skylark', name: 'Skylark 172', role: 'Four-seat light aircraft', category: 'civil',
    blurb: 'High wing, fixed gear, forgiving. The one to learn landings in.',
    type: 'prop', mass: 1050, wingArea: 16.2, power: 125000, propEff: 0.78, staticThrust: 2700,
    cl0: 0.3, clMax: 1.55, aStall: 0.27, alphaMax: 0.3, cd0: 0.034, kInd: 0.055, flapCl: 0.7,
    rollRate: 1.4, pitchRate: 0.75, yawRate: 0.5, gLimit: 4.4, vRef: 42, fbw: false, maxSink: 5, fixedGear: true,
    stats: { speed: 0.12, agility: 0.4, climb: 0.15, ease: 1.0 }, topSpeed: '125 kt', startSpeed: 50,
  },
  {
    id: 'meridian', name: 'Meridian 320', role: 'Twin-jet airliner', category: 'civil',
    blurb: '64 tonnes and 150 seats. Plan the turn early and use the whole runway.',
    type: 'jet', mass: 64000, wingArea: 122, thrust: 240000, abThrust: 0, lapse: 0.0016,
    cl0: 0.25, clMax: 1.5, aStall: 0.26, alphaMax: 0.24, cd0: 0.022, kInd: 0.045, flapCl: 0.9,
    rollRate: 0.6, pitchRate: 0.28, yawRate: 0.2, gLimit: 2.6, vRef: 115, fbw: true, maxSink: 5,
    stats: { speed: 0.6, agility: 0.12, climb: 0.35, ease: 0.3 }, topSpeed: 'Mach 0.82', startSpeed: 140,
  },
];

export const byId = Object.fromEntries(AIRCRAFT.map((a) => [a.id, a]));
