import db from './db.js';

// Real road coordinates along major business corridors
const CHENNAI_ANNA_SALAI_CORRIDOR = [
  { lat: 13.0836, lng: 80.2825, road: 'Anna Salai near Central Metro' },
  { lat: 13.0765, lng: 80.2728, road: 'Anna Salai near LIC Building' },
  { lat: 13.0645, lng: 80.2605, road: 'Anna Salai near Thousand Lights' },
  { lat: 13.0525, lng: 80.2510, road: 'Anna Flyover / Gemini Junction' },
  { lat: 13.0412, lng: 80.2435, road: 'Anna Salai near SIET Teynampet' },
  { lat: 13.0315, lng: 80.2355, road: 'Nandanam Junction' },
  { lat: 13.0195, lng: 80.2240, road: 'Saidapet Metro Corridor' },
  { lat: 13.0085, lng: 80.2125, road: 'Guindy Industrial Estate Hub' }
];

const CHENNAI_OMR_CORRIDOR = [
  { lat: 12.9865, lng: 80.2425, road: 'OMR Road near Tidel Park' },
  { lat: 12.9695, lng: 80.2445, road: 'OMR Road near SRP Tools' },
  { lat: 12.9515, lng: 80.2430, road: 'OMR Road near Perungudi Toll' },
  { lat: 12.9345, lng: 80.2315, road: 'OMR Road near Thoraipakkam' },
  { lat: 12.9150, lng: 80.2280, road: 'OMR IT Expressway near Sholinganallur' },
  { lat: 12.8985, lng: 80.2270, road: 'ELCOT SEZ Tech Park Avenue' }
];

const BENGALURU_ORR_CORRIDOR = [
  { lat: 12.9510, lng: 77.6985, road: 'Marathahalli Outer Ring Road' },
  { lat: 12.9345, lng: 77.6910, road: 'Kadubeesanahalli Tech Park Road' },
  { lat: 12.9260, lng: 77.6835, road: 'Devarabeesanahalli Junction' },
  { lat: 12.9180, lng: 77.6740, road: 'Bellandur Flyover Corridor' },
  { lat: 12.9085, lng: 77.6530, road: 'Iblur Junction / Sarjapur Road' },
  { lat: 12.9165, lng: 77.6210, road: 'HSR Layout 27th Main Road' }
];

const HYDERABAD_HITEC_CORRIDOR = [
  { lat: 17.4475, lng: 78.3765, road: 'Hitec City Main Road' },
  { lat: 17.4390, lng: 78.3780, road: 'Cyber Towers Junction' },
  { lat: 17.4325, lng: 78.3715, road: 'Mindspace IT Park Avenue' },
  { lat: 17.4260, lng: 78.3610, road: 'Inorbit Mall Road / Durgam Cheruvu' },
  { lat: 17.4310, lng: 78.3490, road: 'Knowledge City / Gachibowli Road' }
];

const MUMBAI_BKC_CORRIDOR = [
  { lat: 19.0585, lng: 72.8420, road: 'Bandra Station East / Kalanagar' },
  { lat: 19.0635, lng: 72.8540, road: 'BKC Avenue 3 / Family Court' },
  { lat: 19.0670, lng: 72.8655, road: 'BKC Central Avenue / G Block' },
  { lat: 19.0710, lng: 72.8710, road: 'MMRDA Grounds / Bharat Diamond Bourse' },
  { lat: 19.0745, lng: 72.8795, road: 'Kurla West Link Road' }
];

const CORRIDORS = [
  CHENNAI_ANNA_SALAI_CORRIDOR,
  CHENNAI_OMR_CORRIDOR,
  BENGALURU_ORR_CORRIDOR,
  HYDERABAD_HITEC_CORRIDOR,
  MUMBAI_BKC_CORRIDOR,
];

export async function seedRoadRoutesAndLogins() {
  console.log('🛣️ Seeding real road route coordinates and user login geolocation tracking...');

  // 1. Fetch all visits
  const { rows: visits } = await db.query(`
    SELECT v.id, v.cst_id, v.status, v.start_time, v.arrival_time
    FROM visits v
    ORDER BY v.id ASC
  `);

  console.log(`Found ${visits.length} visits to enrich with road waypoints.`);

  // Clean old visit_locations
  await db.query('DELETE FROM visit_locations');

  for (let i = 0; i < visits.length; i++) {
    const v = visits[i];
    const corridor = CORRIDORS[i % CORRIDORS.length];
    const startTime = new Date(v.start_time || Date.now());

    // Update the visit's start_latitude & arrival_latitude to match the real road corridor start and end
    const startPoint = corridor[0];
    const endPoint = corridor[corridor.length - 1];

    await db.query(`
      UPDATE visits SET
        start_latitude = $1,
        start_longitude = $2,
        arrival_latitude = $3,
        arrival_longitude = $4
      WHERE id = $5
    `, [startPoint.lat, startPoint.lng, endPoint.lat, endPoint.lng, v.id]);

    // Insert waypoints along the road
    for (let ptIdx = 0; ptIdx < corridor.length; ptIdx++) {
      const pt = corridor[ptIdx];
      const ptTime = new Date(startTime.getTime() + ptIdx * 6 * 60 * 1000); // 6 mins apart

      await db.query(`
        INSERT INTO visit_locations (visit_id, latitude, longitude, accuracy, captured_at)
        VALUES ($1, $2, $3, $4, $5)
      `, [
        v.id,
        pt.lat,
        pt.lng,
        12.5, // 12.5m high accuracy GPS
        ptTime.toISOString()
      ]);
    }
  }

  console.log('✅ All visit road route waypoints seeded.');

  // 2. Seed realistic user login/logout geo logs for all active users
  await db.query('DELETE FROM user_login_logs');
  const { rows: users } = await db.query('SELECT id, full_name, role FROM users WHERE is_active = true');

  for (const u of users) {
    // 3-4 login/logout sessions per user over recent days
    for (let sIdx = 0; sIdx < 3; sIdx++) {
      const loginTime = new Date(Date.now() - (sIdx * 24 + 8) * 3600 * 1000);
      const logoutTime = new Date(loginTime.getTime() + 8 * 3600 * 1000);

      // Login event
      await db.query(`
        INSERT INTO user_login_logs (
          user_id, action, ip_address, city, region, country, latitude, longitude, isp, user_agent, created_at
        ) VALUES ($1, 'login', $2, $3, $4, $5, $6, $7, $8, $9, $10)
      `, [
        u.id,
        '49.204.141.244',
        'Chennai',
        'Tamil Nadu',
        'India',
        13.0895,
        80.2739,
        'ACT Fibernet / Beam Telecom',
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
        loginTime.toISOString()
      ]);

      // Logout event
      await db.query(`
        INSERT INTO user_login_logs (
          user_id, action, ip_address, city, region, country, latitude, longitude, isp, user_agent, created_at
        ) VALUES ($1, 'logout', $2, $3, $4, $5, $6, $7, $8, $9, $10)
      `, [
        u.id,
        '49.204.141.244',
        'Chennai',
        'Tamil Nadu',
        'India',
        13.0895,
        80.2739,
        'ACT Fibernet / Beam Telecom',
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36',
        logoutTime.toISOString()
      ]);
    }
  }

  console.log(`✅ Seeded login/logout IP geolocation tracking for ${users.length} users.`);
}

if (process.argv[1] && process.argv[1].endsWith('seedRoadRoutesAndLogins.js')) {
  seedRoadRoutesAndLogins()
    .then(() => {
      console.log('🎉 Road routes and IP geolocation data enrichment complete!');
      process.exit(0);
    })
    .catch(err => {
      console.error('Error seeding road routes and logins:', err);
      process.exit(1);
    });
}
