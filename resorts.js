// id, name, place, region, lat, lon, base ft, summit ft (elevations are approximate)
const RESORTS = [
["alta","Alta","UT","Utah",40.588,-111.638,8530,10550],
["snowbird","Snowbird","UT","Utah",40.581,-111.656,7760,11000],
["brighton","Brighton","UT","Utah",40.598,-111.583,8755,10500],
["solitude","Solitude","UT","Utah",40.620,-111.592,7990,10490],
["park-city","Park City","UT","Utah",40.651,-111.508,6800,10030],
["snowbasin","Snowbasin","UT","Utah",41.216,-111.857,6450,9350],
["powder-mountain","Powder Mountain","UT","Utah",41.379,-111.781,6900,9420],
["vail","Vail","CO","Colorado & New Mexico",39.606,-106.355,8120,11570],
["breckenridge","Breckenridge","CO","Colorado & New Mexico",39.480,-106.067,9600,12998],
["arapahoe-basin","Arapahoe Basin","CO","Colorado & New Mexico",39.642,-105.872,10520,13050],
["copper-mountain","Copper Mountain","CO","Colorado & New Mexico",39.490,-106.160,9710,12310],
["keystone","Keystone","CO","Colorado & New Mexico",39.580,-105.940,9280,12410],
["loveland","Loveland","CO","Colorado & New Mexico",39.680,-105.905,10800,13010],
["eldora","Eldora","CO","Colorado & New Mexico",39.937,-105.590,9200,10800],
["winter-park","Winter Park","CO","Colorado & New Mexico",39.887,-105.763,9000,12060],
["steamboat","Steamboat","CO","Colorado & New Mexico",40.457,-106.805,6900,10570],
["snowmass","Aspen Snowmass","CO","Colorado & New Mexico",39.209,-106.949,8100,12510],
["crested-butte","Crested Butte","CO","Colorado & New Mexico",38.899,-106.965,9375,12160],
["telluride","Telluride","CO","Colorado & New Mexico",37.920,-107.840,8725,13150],
["wolf-creek","Wolf Creek","CO","Colorado & New Mexico",37.472,-106.793,10300,11900],
["taos","Taos","NM","Colorado & New Mexico",36.596,-105.454,9200,12480],
["jackson-hole","Jackson Hole","WY","Northern Rockies",43.588,-110.850,6310,10450],
["grand-targhee","Grand Targhee","WY","Northern Rockies",43.790,-110.940,7850,9860],
["big-sky","Big Sky","MT","Northern Rockies",45.284,-111.420,6800,11170],
["bridger-bowl","Bridger Bowl","MT","Northern Rockies",45.817,-110.910,6100,8700],
["whitefish","Whitefish","MT","Northern Rockies",48.480,-114.350,4460,6820],
["sun-valley","Sun Valley","ID","Northern Rockies",43.660,-114.400,5750,9150],
["schweitzer","Schweitzer","ID","Northern Rockies",48.368,-116.623,4000,6400],
["palisades-tahoe","Palisades Tahoe","CA","California",39.196,-120.250,6200,9050],
["sugar-bowl","Sugar Bowl","CA","California",39.305,-120.334,6880,8380],
["heavenly","Heavenly","CA","California",38.935,-119.940,6260,10070],
["kirkwood","Kirkwood","CA","California",38.685,-120.065,7800,9800],
["mammoth","Mammoth Mountain","CA","California",37.630,-119.033,7950,11050],
["mt-baker","Mt. Baker","WA","Pacific Northwest",48.857,-121.665,3500,5090],
["stevens-pass","Stevens Pass","WA","Pacific Northwest",47.745,-121.089,4060,5850],
["crystal-mountain","Crystal Mountain","WA","Pacific Northwest",46.935,-121.475,4400,7010],
["mt-hood-meadows","Mt. Hood Meadows","OR","Pacific Northwest",45.331,-121.665,4520,7300],
["mt-bachelor","Mt. Bachelor","OR","Pacific Northwest",43.979,-121.688,5700,9065],
["whistler","Whistler Blackcomb","BC","Western Canada",50.080,-122.930,2210,7490],
["revelstoke","Revelstoke","BC","Western Canada",50.958,-118.130,1680,7300],
["kicking-horse","Kicking Horse","BC","Western Canada",51.298,-117.080,3900,8030],
["fernie","Fernie","BC","Western Canada",49.462,-115.100,3450,7000],
["sunshine","Banff Sunshine","AB","Western Canada",51.078,-115.780,5440,8950],
["lake-louise","Lake Louise","AB","Western Canada",51.440,-116.130,5400,8650],
["stowe","Stowe","VT","East",44.530,-72.790,1560,3640],
["jay-peak","Jay Peak","VT","East",44.938,-72.515,1815,3860],
["sugarbush","Sugarbush","VT","East",44.136,-72.900,1480,4080],
["killington","Killington","VT","East",43.626,-72.810,1165,4240],
["whiteface","Whiteface","NY","East",44.366,-73.903,1220,4390],
["sugarloaf","Sugarloaf","ME","East",45.031,-70.313,1420,4240],
["tremblant","Tremblant","QC","East",46.210,-74.585,870,2870]
].map(([id,name,place,region,lat,lon,base,summit]) =>
  ({id,name,place,region,lat,lon,base,summit,
    climate:["California","Pacific Northwest"].includes(region) || id === "whistler" ? "coastal" : "inland", mid:Math.round((base+summit)/2)}));

// Albers equal-area conic, used by both the app and tools/build-map.js
function project(lon, lat) {
  const r = Math.PI/180, a = 29.5*r, b = 52*r, n = (Math.sin(a)+Math.sin(b))/2;
  const c = Math.cos(a)**2 + 2*n*Math.sin(a), rho = p => Math.sqrt(c-2*n*Math.sin(p))/n;
  const th = n*(lon+98)*r, q = rho(lat*r);
  return [1000*q*Math.sin(th), -1000*(rho(42*r)-q*Math.cos(th))];
}
if (typeof module !== "undefined") module.exports = {RESORTS, project};
