// The world catalogue: real places by longitude and latitude. Adding a place is one line here, no new code.
// Tuple: [name, lon, lat, kind, country or sea, what it is known for]
export type Kind = "water" | "sea" | "oil" | "metal" | "gem" | "coal" | "forest" | "farm" | "plant" | "desert" | "ice" | "energy" | "port" | "clean";
export interface KindInfo { label: string; color: string; shape: "circle" | "diamond" | "square"; workers: string[]; machine: string; unit: string }
export type WorldPlace = readonly [name: string, lon: number, lat: number, kind: Kind, where: string, note: string];
export const CATS: Record<Kind, KindInfo> = {
  water:  { label: "Fresh water", color: "#5aa9e6", shape: "diamond", workers: ["Purifier", "Pump operator", "Engineer"], machine: "Pump house, then turbine station, then bottling works", unit: "water" },
  sea:    { label: "Ocean and sea", color: "#2fc4b2", shape: "diamond", workers: ["Fisher", "Netmaker", "Deckhand"], machine: "Skiff, trawler, factory ship", unit: "fish" },
  oil:    { label: "Oil and gas", color: "#ff7a3d", shape: "circle", workers: ["Roughneck", "Refiner", "Spill cleaner"], machine: "Pumpjack, rig, refinery", unit: "oil" },
  metal:  { label: "Gold and metals", color: "#ffd166", shape: "circle", workers: ["Miner", "Blaster", "Assayer"], machine: "Hoist, deep shaft, smelter", unit: "ore" },
  gem:    { label: "Gems and rare earths", color: "#b866f0", shape: "circle", workers: ["Gem cutter", "Driller", "Chemist"], machine: "Pit crane, wash plant, lab", unit: "gems" },
  coal:   { label: "Coal and iron", color: "#8a96c4", shape: "circle", workers: ["Collier", "Train driver", "Smelter"], machine: "Cutter, rail loader, blast furnace", unit: "coal" },
  forest: { label: "Forest", color: "#3fae6a", shape: "circle", workers: ["Lumberjack", "Sawyer", "Planter"], machine: "Saw frame, mill, kiln", unit: "lumber" },
  farm:   { label: "Farmland", color: "#c9d96a", shape: "circle", workers: ["Farmer", "Harvester", "Miller"], machine: "Plough, combine, silo", unit: "grain" },
  plant:  { label: "Cocoa, coffee, tea, spice", color: "#c0773a", shape: "circle", workers: ["Picker", "Drier", "Grader"], machine: "Drying racks, roaster, packing shed", unit: "goods" },
  desert: { label: "Sand, salt, glass", color: "#e0c58a", shape: "circle", workers: ["Digger", "Glassmaker", "Salt raker"], machine: "Sieve, kiln, evaporation pans", unit: "sand" },
  ice:    { label: "Glacier ice", color: "#bfe6ff", shape: "diamond", workers: ["Ice cutter", "Driller", "Engineer"], machine: "Saw, melt rig, pipeline", unit: "clean water" },
  energy: { label: "Power", color: "#f5d95c", shape: "circle", workers: ["Technician", "Lineman", "Engineer"], machine: "Turbine, grid hub, storage", unit: "power" },
  port:   { label: "Ports and straits", color: "#f4f8ff", shape: "square", workers: ["Docker", "Harbour master", "Hauler"], machine: "Quay, crane, canal lock", unit: "shipping" },
  clean:  { label: "Clean-up zones", color: "#7fe3b0", shape: "diamond", workers: ["Cleaner crew", "Diver", "Recycler"], machine: "Skimmer, sorting barge, recycling plant", unit: "quality" },
};

export const PLACES: WorldPlace[] = [
  // ---- fresh water: waterfalls, lakes, rivers
  ["Victoria Falls", 25.9, -17.9, "water", "Zambia / Zimbabwe", "The largest curtain of falling water on Earth"],
  ["Angel Falls", -62.5, 5.97, "water", "Venezuela", "The tallest waterfall, 979 m"],
  ["Iguazu Falls", -54.4, -25.7, "water", "Argentina / Brazil", "Hundreds of falls in one horseshoe"],
  ["Niagara Falls", -79.1, 43.1, "water", "Canada / USA", "A fifth of the world's fresh water passes by"],
  ["Erin-Ijesha Falls", 4.9, 7.5, "water", "Nigeria", "Seven-step falls in the hills of Osun"],
  ["Gurara Falls", 7.0, 9.4, "water", "Nigeria", "Wide falls on the Gurara river"],
  ["Lake Baikal", 108, 53.5, "water", "Russia", "A fifth of the world's unfrozen fresh water"],
  ["Lake Victoria", 33, -1, "water", "Uganda / Kenya / Tanzania", "Africa's largest lake, source of the White Nile"],
  ["Lake Superior", -87.5, 47.7, "water", "Canada / USA", "The largest of the Great Lakes"],
  ["Lake Chad", 14, 13, "water", "Nigeria / Chad / Niger / Cameroon", "Shrinking: 90% lost since the 1960s. Worth saving"],
  ["Lake Titicaca", -69.4, -15.8, "water", "Peru / Bolivia", "The highest big lake in the world"],
  ["Lake Tanganyika", 29.5, -6.2, "water", "Tanzania / DR Congo", "The longest and second deepest freshwater lake"],
  ["Niger River inland delta", -4.5, 14.5, "water", "Mali", "A green sea in the Sahel"],
  ["Nile Delta", 31, 31, "water", "Egypt", "Where the longest river meets the sea"],
  ["Amazon River mouth", -50, -0.5, "water", "Brazil", "A fifth of all river water into the oceans"],
  ["Ganges Delta", 89, 22.5, "water", "Bangladesh / India", "The largest delta, home to hundreds of millions"],
  ["Mekong Delta", 105.5, 10, "water", "Vietnam", "Rice and fish for a nation"],
  ["Mississippi Delta", -90, 29, "water", "USA", "A continent's rivers reach the Gulf"],
  ["Congo River", 15.3, -4.3, "water", "DR Congo / Congo", "The deepest river, 220 m"],
  ["Yangtze Gorge", 111, 30.8, "water", "China", "Asia's longest river"],
  // ---- oceans and seas
  ["Grand Banks", -50, 45, "sea", "North Atlantic", "Cod grounds that fed a continent"],
  ["Humboldt Current", -78, -12, "sea", "Pacific off Peru", "The richest fishery on Earth: anchovy"],
  ["Gulf of Guinea", 3, 3, "sea", "Atlantic off Nigeria and Ghana", "Tuna, and an offshore oil coast"],
  ["Great Barrier Reef", 147, -18, "sea", "Australia", "Coral, pearls, the biggest living structure"],
  ["South China Sea", 113, 12, "sea", "East Asia", "A tenth of the world's fish catch"],
  ["Bering Sea", -175, 58, "sea", "Alaska / Russia", "Crab, pollock and salmon"],
  ["Sargasso Sea", -60, 28, "sea", "North Atlantic", "A sea with no shore, a floating forest of weed"],
  ["Indian Ocean tuna", 70, -5, "sea", "Indian Ocean", "Yellowfin and skipjack"],
  ["Antarctic krill", -55, -62, "sea", "Southern Ocean", "The food of the great whales"],
  ["Clipperton nodules", -130, 14, "sea", "Pacific seabed", "Fields of metal-rich stones on the deep floor"],
  ["Mediterranean", 18, 35, "sea", "Mediterranean Sea", "Sardines, sponges, the oldest sea trade"],
  ["Red Sea pearls", 38, 20, "sea", "Red Sea", "Pearl banks and reefs"],
  ["North Sea oil", 3, 57, "oil", "UK / Norway", "Platforms in grey water"],
  ["Caspian Sea", 50, 42, "oil", "Kazakhstan / Azerbaijan / Iran", "Oil and the sturgeon that give caviar"],
  ["Dead Sea", 35.5, 31.5, "desert", "Israel / Jordan", "Salt and minerals, the lowest land on Earth"],
  // ---- oil and gas
  ["Niger Delta", 6.3, 5, "oil", "Nigeria", "Africa's biggest oil region, and its spills"],
  ["Ghawar field", 49.6, 25.4, "oil", "Saudi Arabia", "The largest oil field ever found"],
  ["Permian Basin", -102, 31.9, "oil", "Texas, USA", "Pumpjacks to the horizon"],
  ["West Siberian basin", 73, 61, "oil", "Russia", "Oil and gas under the frozen bog"],
  ["Alberta oil sands", -111.5, 57, "oil", "Canada", "Oil locked in sand"],
  ["North Field", 51.5, 26, "oil", "Qatar", "The biggest gas field in the world"],
  ["Bonny LNG", 7.2, 4.4, "oil", "Nigeria", "Gas shipped from the delta"],
  // ---- gold and metals
  ["Witwatersrand", 28, -26.2, "metal", "South Africa", "Where a third of all gold ever mined came from"],
  ["Kalgoorlie Super Pit", 121.5, -30.8, "metal", "Australia", "A pit so big it is seen from space"],
  ["Klondike", -139, 64, "metal", "Yukon, Canada", "The gold rush"],
  ["Obuasi", -1.7, 6.2, "metal", "Ghana", "Gold Coast gold"],
  ["Zamfara gold", 6.2, 12, "metal", "Nigeria", "Gold fields of the north-west"],
  ["Jos Plateau tin", 8.9, 9.9, "metal", "Nigeria", "Tin since the 1900s"],
  ["Atacama copper", -68.9, -22.3, "metal", "Chile", "Chuquicamata, the open pit that powers wires"],
  ["Copperbelt", 28, -12.8, "metal", "Zambia / DR Congo", "Copper and cobalt"],
  ["Bingham Canyon", -112, 40.5, "metal", "Utah, USA", "Copper in a mile-deep pit"],
  ["Pilbara iron", 118.5, -22.5, "coal", "Australia", "Red earth, a world of steel"],
  ["Carajas", -50.2, -6, "coal", "Brazil", "Iron in the rainforest"],
  ["Ruhr", 7.3, 51.5, "coal", "Germany", "The coal and steel heartland. The Black Train starts here"],
  ["Shanxi coal", 112, 37.5, "coal", "China", "The country's coal belt"],
  ["Powder River Basin", -105.5, 44.5, "coal", "Wyoming, USA", "Mile-long coal trains"],
  // ---- gems, rare earths
  ["Jwaneng", 24.7, -24.6, "gem", "Botswana", "The richest diamond mine"],
  ["Mirny", 113.9, 62.5, "gem", "Siberia, Russia", "A diamond pit with its own weather"],
  ["Salar de Uyuni", -67.5, -20.3, "gem", "Bolivia", "The biggest lithium flats, a mirror of salt"],
  ["Baotou", 110, 40.6, "gem", "Inner Mongolia, China", "Most of the world's rare earths"],
  ["Athabasca uranium", -108, 58.5, "gem", "Canada", "The highest-grade uranium"],
  ["Mogok rubies", 96.5, 22.9, "gem", "Myanmar", "Pigeon-blood rubies"],
  // ---- forests
  ["Amazon rainforest", -62, -3, "forest", "Brazil", "A tenth of all species"],
  ["Congo basin", 22, 0, "forest", "DR Congo / Gabon", "The second great rainforest"],
  ["Siberian taiga", 100, 60, "forest", "Russia", "A fifth of all trees"],
  ["Pacific north-west", -123, 47, "forest", "USA / Canada", "Redwoods and firs"],
  ["Borneo rainforest", 114, 1, "forest", "Indonesia / Malaysia", "Orangutans and hardwood"],
  ["Cross River forest", 8.6, 5.8, "forest", "Nigeria", "The last big rainforest in Nigeria"],
  ["Scandinavian forest", 17, 62, "forest", "Sweden / Finland", "Pine and spruce"],
  // ---- farmland
  ["Ukraine black earth", 32, 49, "farm", "Ukraine", "The breadbasket of Europe"],
  ["US Midwest", -93, 41.5, "farm", "USA", "Corn belt"],
  ["Punjab", 75, 31, "farm", "India / Pakistan", "Wheat and rice, land of five rivers"],
  ["Pampas", -62, -34, "farm", "Argentina", "Grass and grain"],
  ["Kano groundnut belt", 8.5, 12, "farm", "Nigeria", "Groundnuts, millet, cotton of the north"],
  ["Nile valley", 32.6, 25.7, "farm", "Egypt", "Fields on a ribbon of river"],
  ["Murray-Darling", 145, -34.5, "farm", "Australia", "Wheat and wool"],
  ["Xinjiang cotton", 85, 41, "farm", "China", "A fifth of the world's cotton"],
  // ---- plantations
  ["Ondo cocoa", 5, 7.1, "plant", "Nigeria", "Cocoa of the south-west"],
  ["Ashanti cocoa", -1.6, 6.7, "plant", "Ghana", "Chocolate's first home"],
  ["Ivory Coast cocoa", -5.5, 6.8, "plant", "Ivory Coast", "A third of the world's cocoa"],
  ["Kaffa coffee", 36, 7, "plant", "Ethiopia", "Where coffee was discovered"],
  ["Colombian coffee", -75.7, 4.5, "plant", "Colombia", "Mountain coffee"],
  ["Assam tea", 92.9, 26.2, "plant", "India", "Tea gardens in the river valley"],
  ["Kerala spices", 76.3, 10, "plant", "India", "Pepper and cardamom"],
  ["Sumatra palm", 101, 2, "plant", "Indonesia", "Palm oil, rubber and spice"],
  ["Andalusia olives", -5, 37.5, "plant", "Spain", "A sea of olive trees"],
  // ---- desert
  ["Sahara", 10, 25, "desert", "Libya / Algeria", "The largest hot desert: sand and glass"],
  ["Gobi", 105, 43, "desert", "Mongolia / China", "Cold desert, fossils and dust"],
  ["Namib", 15, -24, "desert", "Namibia", "The oldest desert, and diamonds on the beach"],
  ["Rub al Khali", 51, 21, "desert", "Saudi Arabia", "The empty quarter"],
  ["Danakil", 40.3, 14, "desert", "Ethiopia", "Salt, sulphur, and the hottest place on Earth"],
  // ---- ice
  ["Greenland ice sheet", -40, 72, "ice", "Greenland", "Water from the last ice age"],
  ["Himalaya glaciers", 79, 31, "ice", "India / Nepal", "The third pole: water for a billion"],
  ["Antarctica", 0, -80, "ice", "Antarctica", "Nine tenths of all the ice"],
  ["Alps", 8.5, 46.5, "ice", "Switzerland", "The water tower of Europe"],
  // ---- power
  ["Iceland geothermal", -21, 64.1, "energy", "Iceland", "Heat from the ground"],
  ["Olkaria", 36.3, -0.9, "energy", "Kenya", "Geothermal in the Rift Valley"],
  ["Three Gorges Dam", 111, 30.8, "energy", "China", "The biggest power station"],
  ["Itaipu", -54.6, -25.4, "energy", "Brazil / Paraguay", "Hydro on the border"],
  ["Kainji Dam", 4.6, 10.4, "energy", "Nigeria", "Power on the Niger"],
  ["Inga falls", 13.6, -5.5, "energy", "DR Congo", "The world's largest hydro potential"],
  ["Bay of Fundy", -64.5, 45.3, "energy", "Canada", "The highest tides on Earth"],
  ["Patagonian wind", -70, -50, "energy", "Chile / Argentina", "The windiest land"],
  ["Ouarzazate solar", -6.9, 31, "energy", "Morocco", "A mirror field in the desert"],
  // ---- ports and straits
  ["Lagos", 3.4, 6.45, "port", "Nigeria", "West Africa's biggest port"],
  ["Rotterdam", 4.1, 51.9, "port", "Netherlands", "Europe's door"],
  ["Singapore", 103.8, 1.3, "port", "Singapore", "The crossroads of Asia"],
  ["Panama Canal", -79.5, 9, "port", "Panama", "Two oceans in a day"],
  ["Suez Canal", 32.3, 30.5, "port", "Egypt", "Europe to Asia in a straight line"],
  ["Cape of Good Hope", 18.4, -34.4, "port", "South Africa", "The long way round"],
  ["Shanghai", 121.5, 31.2, "port", "China", "The busiest port of all"],
  // ---- clean-up
  ["Pacific garbage patch", -145, 35, "clean", "North Pacific", "A floating field of plastic. Clean it, and the sea pays"],
  ["Niger Delta spill zone", 6.9, 4.7, "clean", "Nigeria", "Decades of oil on the water. Clean it and the delta recovers"],
  ["Aral Sea", 60, 45, "clean", "Kazakhstan / Uzbekistan", "A sea that vanished"],
  ["Ganges ghats", 83, 25.3, "clean", "India", "A river to clean"],
  ["Agbogbloshie", -0.23, 5.55, "clean", "Ghana", "Where old electronics end up"],
];

export const WARRIORS: [name: string, role: string, status: string][] = [
  ["Archer", "Ranged. Watches from the towers.", "fights today"],
  ["Shieldbearer", "Holds the gate and draws fire.", "fights today (as the melee enemy)"],
  ["Brute", "Heavy and slow, hits hardest.", "fights today"],
  ["Crossbowman", "Long range, big damage, slow to reload.", "new"],
  ["Sled rider", "Fast raider who goes round the wall.", "new"],
  ["Medic", "Heals the garrison during a fight.", "new"],
  ["Siege engineer", "Breaks the palisade. Attack only.", "new"],
  ["Harpooner", "Defends sea and lake places from boats.", "new"],
  ["Sapper", "Blasts a way in; Cinders already burst in our fights.", "new"],
  ["Snowshoe ranger", "Lays traps on the road to a place.", "new"],
  ["Standard bearer", "A banner that makes the troops around it hit harder.", "new"],
  ["Scout", "Reveals what a garrison holds. After the MVP.", "later"],
  ["Yeti guard", "Rare. For Mystic Yeti holders.", "later"],
];

// ---- what the chain needs to know about each kind of place ---------------------------------------------------------

/** The contract's number for each kind: the order here is the order of `Kind`. */
export const KIND_ORDER: Kind[] = ["water", "sea", "oil", "metal", "gem", "coal", "forest", "farm", "plant", "desert", "ice", "energy", "port", "clean"];

/** Resource numbers. 0 gold, 2 gems, 3 water, 4 lumber, 5 sand are the game's own; the rest start at 16. */
export const RESOURCE: Record<Kind, number> = {
  water: 3, sea: 17, oil: 18, metal: 0, gem: 2, coal: 21, forest: 4, farm: 23, plant: 24, desert: 5, ice: 26, energy: 27, port: 28, clean: 29,
};
export const RESOURCE_NAMES: Record<number, string> = { 0: "gold", 1: "cash", 2: "gems", 3: "water", 4: "lumber", 5: "sand", 17: "fish", 18: "oil", 21: "coal", 23: "grain", 24: "spice", 26: "ice", 27: "power", 28: "shipping", 29: "recycled goods" };

export const kindIndex = (k: Kind) => KIND_ORDER.indexOf(k);

/** A place's key: its name as a word, used on the server and in deployments.json. */
export const placeKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

/** Quality when nobody has worked on it: a place that needs cleaning starts low. */
export const baseQuality = (k: Kind) => (k === "clean" ? 25 : 100);

/** What an upgrade costs besides gold: the resource of another kind of place, so places and clans depend on each other. */
export function upgradeResource(k: Kind): number {
  const other = RESOURCE[KIND_ORDER[(kindIndex(k) + 5) % KIND_ORDER.length]];
  return other === 0 ? RESOURCE.water : other;
}

/** Gathered by each worker in an hour. */
export const RATE = 10;

/** Worker kind number on the chain: 16 + kind * 3 + role. */
export const workerKind = (k: Kind, role: number) => 16 + kindIndex(k) * 3 + role;
