// Test disasters for the second story on the same Vienna map: an evening open-air festival on the Donauinsel
// (WORLD=festival, world-festival.json). Same format as scenarios-vienna.mjs. It shows the same engine is not
// only for floods. Unless "fresh" is set, the shuttle van (2) is already driving from the shuttle stop at
// Mexikoplatz to the guest in a wheelchair (3) at Copa Beach, over Lassallestraße and the Reichsbrücke.
// 1 = festival guest at the main stage, 4 = festival doctor in the medic tent, 5 = steward at the north exit
// (Brigittenauer Brücke), 6 = U-Bahn staff at U1 Donauinsel.

const RB = 'Reichsbrücke', BB = 'Brigittenauer Brücke', PB = 'Praterbrücke';
export const festivalScenarios = [
  ['Crowd crush closes the Reichsbrücke', [['6', 'People are pushing on the Reichsbrücke, it is dangerous, the police closed it.', 'bad:Reichsbrücke']], { told: ['2', '3'], quiet: ['4', '5'], asked: ['2'], status: { [RB]: 'unconfirmed' }, via: [BB], avoid: [RB] }],
  ['In German: too many people on the bridge', [['1', 'Die Reichsbrücke ist gesperrt, viel zu viele Leute!', 'bad:Reichsbrücke']], { told: ['2', '3'], via: [BB], avoid: [RB] }],
  ['Both bridges full', [['1', 'Die Reichsbrücke ist gesperrt, viel zu viele Leute!', 'bad:Reichsbrücke'], ['5', 'The Brigittenauer Brücke is blocked by the crowd too.', 'bad:Brigittenauer_Brücke']], { told: ['2', '3'], via: [PB], avoid: [RB, BB] }],
  ['Stage roof swaying in the storm', [['1', 'The roof of the main stage is swaying in the wind, it looks dangerous!', 'bad:stage']], { quiet: ['2', '3'], asked: ['4'], status: { stage: 'unconfirmed' }, via: [RB] }],
  ['U1 station closed', [['6', 'The U1 station is closed, the platform is too full.', 'bad:ubahn']], { quiet: ['2', '3', '5'], status: { ubahn: 'unconfirmed' }, via: [RB] }],
  ['Lightning at Copa Beach', [['1', 'Lightning hit Copa Beach, there is a fire!', 'bad:copa']], { told: ['2', '3'], quiet: ['4', '5'], asked: ['3'], via: [RB] }],
  ['Steward and guest disagree about the north exit', [['5', 'The north exit is blocked, people are pushing.', 'bad:northexit'], ['1', 'No, the north exit is clear, I just walked through it.', 'ok:northexit=']], { told: ['5'], asked: ['5', '4'], status: { northexit: 'disputed' }, via: [RB] }],
  ['Exit closes and opens again', [['5', 'We had to close the north exit, it is blocked.', 'bad:northexit'], ['5', 'The north exit is open again.', 'ok:northexit=']], { quiet: ['2', '3'], status: { northexit: 'false' } }],
  ['Guest lies, U-Bahn staff and wheelchair guest correct it', [['1', 'The Reichsbrücke collapsed!', 'bad:Reichsbrücke'], ['6', 'No, the Reichsbrücke is fine, I am standing on it.', 'ok:Reichsbrücke='], ['3', 'The Reichsbrücke is still standing, I can see it.', 'ok:Reichsbrücke=']], { told: ['2', '3'], status: { [RB]: 'false' }, via: [RB] }],
  ['Coordinator overrules a U1 rumour', [['1', 'Someone said the U1 station is on fire.', 'bad:ubahn'], ['false', 'ubahn']], { told: ['6'], status: { ubahn: 'false' } }],
  ['Hurt guest at the stage, doctor comes', [['1', 'I fell off a fence and I am bleeding, I need a doctor.', 'need:medical'], ['4', 'I am a doctor in the medic tent, I can come.', 'offer:medical'], ['approve']], { told: ['1', '4'], rescue: ['4>1', '2>3'] }],
  ['The only shuttle breaks down', [['2', 'My van broke down, the engine is dead.', 'gone']], { told: ['3'], noRescue: true }],
  ['Shuttle breaks down, taxi from Praterstern', [['2', 'My van broke down, the engine is dead.', 'gone'], ['7', 'I am at Praterstern and I have a car.', 'at:praterstern offer:vehicle']], { told: ['3'], rescue: ['7>3'], place: { 7: 'praterstern' } }],
  ['First shuttle match', [['3', 'I am in a wheelchair and stuck at Copa Beach, please pick me up.', 'need:evacuation'], ['2', 'I have a van and I can help.', 'offer:vehicle']], { rescue: ['2>3'], via: [RB] }, 'fresh'],
  ['Small talk about the band', [['1', 'The band was amazing, best concert of the year!', '']], { quiet: ['2', '3', '4', '5', '6'], noReport: true }],
  ['Only a question', [['2', 'Is the Reichsbrücke still open?', '']], { quiet: ['1', '3', '4', '5', '6'], noReport: true }],
];
