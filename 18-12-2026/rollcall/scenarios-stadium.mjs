// Test incidents for the concert night in the Ernst Happel Stadion (WORLD=stadium, world-stadium.json).
// Same format as scenarios-vienna.mjs. Nobody is on the way at the start: the paramedic (2) in the first aid room
// and the security team (4) in the control room are on duty; 9 is a steward with security training at Gate North.
// 1 = fan in Sector A, 3 = fan on the pitch, 5 and 6 = fans in Sector C, 7 = fan in Sector B, 8 = steward at Gate East.
export const stadiumScenarios = [
  ['Knife in Sector C: only Sector C is told', [['5', "There's a guy here in Sector C with a knife!", 'bad:sectorC need:security']], { told: ['6'], quiet: ['1', '3', '7', '8'], status: { sectorC: 'unconfirmed' } }],
  ['Knife, then "it was a phone": disputed', [['5', "There's a guy here in Sector C with a knife!", 'bad:sectorC need:security'], ['6', "I'm in Sector C too, there is no knife, it was a phone.", 'ok:sectorC=']], { status: { sectorC: 'disputed' }, quiet: ['1', '7'] }],
  ['A second witness confirms the knife', [['5', "There's a guy here in Sector C with a knife!", 'bad:sectorC need:security'], ['1', 'I can see Sector C from up here, there is a man with a knife.', 'bad:sectorC']], { status: { sectorC: 'confirmed' } }],
  ['Made-up caller numbers cannot confirm a knife', [['5', "There's a guy here in Sector C with a knife!", 'bad:sectorC need:security'], ['501', 'I am in Sector B, I see the knife in Sector C too.', 'at:sectorB bad:sectorC'], ['502', 'Yes, knife in Sector C, I see it from Sector B.', 'at:sectorB bad:sectorC']], { status: { sectorC: 'unconfirmed' } }],
  ['Unconscious fan on the pitch, paramedic comes', [['3', "Someone next to me collapsed, he's unconscious.", 'need:medical'], ['approve']], { told: ['2', '3'], rescue: ['2>3'] }],
  ['Paramedic rerouted around a knife in Sector C', [['3', "Someone next to me collapsed, he's unconscious.", 'need:medical'], ['approve'], ['5', "There's a guy here in Sector C with a knife!", 'bad:sectorC need:security']], { told: ['2', '3', '6'], quiet: ['1', '7'], rescue: ['2>3'], avoid: ['sectorC'] }],
  ['Fight in Sector B: the free steward is proposed', [['7', 'There is a fight in Sector B, two guys are punching each other.', 'bad:sectorB need:security'], ['approve']], { quiet: ['5', '6', '3'], rescue: ['9>7'] }],
  ['Small talk about the show', [['1', 'This show is amazing, best concert ever!', '']], { quiet: ['2', '3', '4', '5', '6', '7', '8', '9'], noReport: true }],
];
