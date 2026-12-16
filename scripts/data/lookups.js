/** Options of every drop-down in the website and the app. Codes marked "fixed" are compared in the code: do not change them. */
const code = (label) => label.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
const opts = (...labels) => labels.map((label) => ({ label, value: code(label) }));
const fixed = (pairs) => pairs.map(([label, value]) => ({ label, value }));
const numbered = (labels) => labels.map((label, i) => ({ label, value: i + 1 }));

const rashi = opts("Mesh", "Vrishabh", "Mithun", "Kark", "Simha", "Kanya", "Tula", "Vrishchik", "Dhanu", "Makar", "Kumbh", "Meen");

const degrees = opts(
  "B.Tech", "B.E", "M.Tech", "M.E", "B.Arch", "M.Arch", "BCA", "MCA", "B.Sc IT / Computer Science", "M.Sc IT / Computer Science", "B.Com", "M.Com", "CA", "CS", "ICWA / CMA", "CFA", "MBA", "PGDM", "BBA", "BBM", "BMS",
  "B.Sc", "M.Sc", "B.A", "M.A", "B.Ed", "M.Ed", "D.El.Ed", "BFA", "MFA", "B.Des", "M.Des", "BHM", "MSW", "B.Lib", "Journalism / Mass Communication", "LLB", "LLM", "MBBS", "MD", "MS (Medical)", "BDS", "MDS", "BAMS", "BHMS", "BUMS", "B.Pharma", "M.Pharma", "Pharm.D", "BPT", "MPT", "B.Sc Nursing", "GNM / ANM", "B.V.Sc", "M.V.Sc",
  "B.Sc Agriculture", "M.Sc Agriculture", "M.Phil", "PhD", "Other Doctorate", "Other Master's Degree", "Other Bachelor's Degree", "Diploma", "ITI", "Trade School", "Higher Secondary (12th)", "High School", "Below High School", "Other"
);

const occupations = opts(
  "Software Professional", "Hardware / Networking Professional", "Data Scientist / Analyst", "Web / UI Designer", "IT Manager", "Civil Engineer", "Mechanical Engineer", "Electrical Engineer", "Electronics Engineer", "Other Engineer", "Architect", "Project Manager",
  "Doctor", "Dentist", "Surgeon", "Ayurvedic / Homeopathic Doctor", "Veterinary Doctor", "Nurse", "Pharmacist", "Physiotherapist", "Medical Representative", "Healthcare Professional",
  "Teacher", "Professor", "Research Scholar", "Education Professional", "Librarian",
  "Chartered Accountant", "Company Secretary", "Accountant", "Banking Professional", "Finance Professional", "Insurance Professional", "Auditor",
  "Civil Services (IAS / IPS / IFS)", "Government Officer", "Government Clerk", "Railway Employee", "Public Sector Employee", "Police Officer", "Army Officer", "Navy Officer", "Air Force Officer", "Defence Personnel", "Judge",
  "Lawyer", "Legal Professional", "HR Professional", "Marketing Professional", "Sales Professional", "Operations Manager", "Business Analyst", "Consultant", "Customer Support", "Administrator", "Manager", "Senior Manager / Director", "CXO / Founder",
  "Business Owner", "Shop Owner", "Contractor", "Agent / Broker", "Farmer", "Freelancer", "Pilot", "Cabin Crew", "Merchant Navy", "Hotel / Hospitality Professional", "Chef", "Travel Professional",
  "Designer", "Interior Designer", "Fashion Designer", "Artist", "Musician", "Photographer", "Journalist", "Writer", "Media Professional", "Actor / Model", "Sports Person", "Fitness Trainer", "Beautician", "Technician", "Electrician", "Driver", "Skilled Worker", "Social Worker", "Clerk", "Scientist", "Student", "Looking for a job", "Retired", "Not Working", "Other"
);

const parentJobs = opts("Business", "Service - Private", "Service - Government", "Army / Armed Forces", "Farmer", "Doctor", "Teacher", "Lawyer", "Civil Services", "Retired", "Not employed", "Passed away");

const castes = opts(
  "Agarwal", "Ahir", "Arora", "Arya Vysya", "Badhai", "Baidya", "Baniya", "Baniya - Barnwal", "Baniya - Gupta", "Baniya - Kumuti", "Baniya - Mahajan", "Baniya - Maheshwari", "Baniya - Oswal", "Baniya - Rauniyar", "Banjara", "Barai", "Bhandari", "Bhatia", "Bhavsar", "Bhumihar", "Billava", "Bishnoi",
  "Brahmin", "Brahmin - Bhargava", "Brahmin - Deshastha", "Brahmin - Garhwali", "Brahmin - Gaur", "Brahmin - Gujarati", "Brahmin - Iyengar", "Brahmin - Iyer", "Brahmin - Kanyakubja", "Brahmin - Kokanastha", "Brahmin - Kumaoni", "Brahmin - Maithil", "Brahmin - Namboodiri", "Brahmin - Niyogi", "Brahmin - Sanadhya", "Brahmin - Saraswat", "Brahmin - Saryuparin", "Brahmin - Smartha", "Brahmin - Tyagi", "Brahmin - Vaidiki",
  "Bunt", "Chamar / Jatav", "Chaurasia", "Chettiar", "Devanga", "Dhangar", "Dhobi / Rajak", "Dusadh / Paswan", "Ezhava", "Garhwali", "Goud", "Gounder", "Gowda", "Gujjar", "Halwai", "Jaiswal / Kalwar", "Jangid", "Jat", "Kahar", "Kamma", "Kapu", "Kashyap", "Kayastha", "Khandelwal", "Khatik", "Khatri", "Kori / Koli", "Kshatriya", "Kumawat", "Kumhar / Prajapati", "Kunbi", "Kurmi", "Kushwaha / Maurya", "Lingayat", "Lodhi", "Lohana", "Lohar / Vishwakarma", "Madiga", "Mala", "Mali / Saini", "Mallah / Nishad", "Maratha", "Marwari", "Mudaliar", "Nadar", "Nai / Sen", "Naidu", "Nair", "Pal / Gadariya", "Panchal", "Pasi", "Patel", "Patel - Kadva", "Patel - Leva", "Pillai", "Porwal", "Rajput", "Rajput - Garhwali", "Rajput - Kumaoni", "Rajput - Lodhi", "Ramgarhia", "Ravidasia", "Reddy", "Sahu / Teli", "Scheduled Caste", "Scheduled Tribe", "Sindhi", "Sonar / Soni", "Thakur", "Thevar", "Vaishnav", "Vaishya", "Valmiki", "Vanniyar", "Velama", "Vokkaliga", "Yadav",
  "Jain - Digambar", "Jain - Shwetambar", "Sikh - Arora", "Sikh - Jat", "Sikh - Khatri", "Sikh - Ramgarhia", "Muslim - Sunni", "Muslim - Shia", "Christian - Catholic", "Christian - Protestant", "Intercaste", "Other", "Prefer not to say"
);

module.exports = {
  // 14 steps: the match rules use the position (1 to 14)
  income: numbered(["Rs. 0 - 1 Lakh", "Rs. 1 - 2 Lakh", "Rs. 2 - 3 Lakh", "Rs. 3 - 4 Lakh", "Rs. 4 - 5 Lakh", "Rs. 5 - 7.5 Lakh", "Rs. 7.5 - 10 Lakh", "Rs. 10 - 15 Lakh", "Rs. 15 - 20 Lakh", "Rs. 20 - 25 Lakh", "Rs. 25 - 35 Lakh", "Rs. 35 - 50 Lakh", "Rs. 50 - 70 Lakh", "Rs. 70 Lakh and above"]),
  usdIncome: numbered(["Under $25,000", "$25,001 - 40,000", "$40,001 - 60,000", "$60,001 - 80,000", "$80,001 - 100,000", "$100,001 - 150,000", "$150,001 - 200,000", "$200,001 and above"]),
  // "pvtSct" is fixed: the website and the app send it for the private sector
  employed_in: [...fixed([["Private Sector", "pvtSct"]]), ...opts("Government / Public Sector", "Civil Services", "Defence", "Business / Self Employed", "Not Working")],
  familyStatus: opts("Rich / Affluent", "Upper Middle Class", "Middle Class", "Lower Middle Class"),
  familyType: opts("Joint Family", "Nuclear Family", "Other"),
  familyValues: opts("Orthodox", "Conservative", "Moderate", "Liberal"),
  fathersOccupation: parentJobs,
  mothersOccupation: [...opts("Homemaker"), ...parentJobs],
  height: Array.from({ length: 37 }, (_, i) => {
    const inches = 48 + i;
    return { label: `${Math.floor(inches / 12)}'${inches % 12}" (${(inches * 0.0254).toFixed(2)} mts)`, value: inches };
  }),
  age: Array.from({ length: 53 }, (_, i) => ({ label: `${18 + i}`, value: 18 + i })),
  highestEducation: degrees,
  qualification: degrees,
  occupation: occupations,
  rashi,
  horoscopes: rashi,
  nakshatra: opts("Ashwini", "Bharani", "Krittika", "Rohini", "Mrigashira", "Ardra", "Punarvasu", "Pushya", "Ashlesha", "Magha", "Purva Phalguni", "Uttara Phalguni", "Hasta", "Chitra", "Swati", "Vishakha", "Anuradha", "Jyeshtha", "Mula", "Purva Ashadha", "Uttara Ashadha", "Shravana", "Dhanishta", "Shatabhisha", "Purva Bhadrapada", "Uttara Bhadrapada", "Revati"),
  casts: castes,
  // Codes as in the old product: the app sends the first three letters
  religion: fixed([["Hindu", "hin"], ["Muslim", "mus"], ["Sikh", "sik"], ["Christian", "chr"], ["Jain", "jai"], ["Buddhist", "bud"], ["Parsi", "par"], ["Jewish", "jew"], ["Spiritual", "spi"], ["Other", "oth"]]),
  motherTongue: opts("Hindi", "Awadhi", "Bhojpuri", "Bengali", "Gujarati", "Kannada", "Malayalam", "Marathi", "Odia", "Punjabi", "Tamil", "Telugu", "English", "Assamese", "Bundeli", "Chhattisgarhi", "Dogri", "Garhwali", "Haryanvi", "Himachali / Pahari", "Kashmiri", "Konkani", "Kumaoni", "Kutchi", "Maithili", "Magahi", "Manipuri", "Marwari", "Nepali", "Rajasthani", "Sanskrit", "Sindhi", "Tulu", "Urdu", "Other"),
  languages: opts("Hindi", "English", "Bengali", "Gujarati", "Kannada", "Malayalam", "Marathi", "Odia", "Punjabi", "Sanskrit", "Tamil", "Telugu", "Urdu", "French", "German", "Spanish", "Other"),
  // fixed
  maritalStatus: fixed([["Never Married", "nvm"], ["Awaiting Divorce", "pend"], ["Divorced", "div"], ["Widowed", "wid"], ["Separated", "sep"], ["Annulled", "ann"]]),
  // fixed
  manglik: fixed([["Manglik", "man"], ["Non Manglik", "non"], ["Anshik (Partial)", "ang"], ["Don't know", "N/A"]]),
  managedBy: opts("Self", "Parent", "Sibling", "Relative", "Friend", "Other"),
  residentialStatus: opts("Citizen", "Permanent Resident", "Work Permit", "Student Visa", "Temporary Visa"),
  bodyType: opts("Slim", "Average", "Athletic", "Heavy"),
  disability: opts("None", "Physical disability", "Prefer not to say"),
  thalassemia: opts("No", "Minor", "Major", "Not tested"),
  dietaryHabits: opts("Vegetarian", "Eggetarian", "Non Vegetarian", "Jain", "Vegan"),
  drinkingHabits: opts("Never", "Occasionally", "Regularly"),
  smokingHabits: opts("Never", "Occasionally", "Regularly"),
  livingWithParents: fixed([["Yes", "Y"], ["No", "N"]]),
  hobbies: opts("Meditation", "Reading", "Cooking", "Travel", "Gardening", "Photography", "Painting", "Singing", "Dancing", "Playing an instrument", "Writing", "Handicrafts", "Yoga", "Trekking", "Cycling", "Bird watching", "Collecting", "Puzzles", "Films", "Other"),
  interests: opts("Spirituality", "Volunteering", "Technology", "Nature", "Fitness", "Writing", "Social service", "Music", "Art", "History", "Science", "Politics", "Astrology", "Environment", "Animals", "Business", "Other"),
  music: opts("Bhajans", "Classical", "Ghazals", "Old Hindi Songs", "Instrumental", "Bollywood", "Sufi", "Qawwali", "Folk", "Indipop", "Western", "Jazz", "Other"),
  books: opts("Spiritual", "Biographies", "Fiction", "History", "Self Help", "Philosophy", "Poetry", "Business", "Science", "Classics", "Comics", "Magazines", "Other"),
  sports: opts("Cricket", "Badminton", "Yoga", "Football", "Chess", "Running", "Walking", "Cycling", "Swimming", "Table Tennis", "Tennis", "Volleyball", "Kabaddi", "Hockey", "Carrom", "Gym", "Other"),
  cuisines: opts("North Indian", "South Indian", "Gujarati", "Bengali", "Continental", "Chinese", "Punjabi", "Rajasthani", "Maharashtrian", "Italian", "Thai", "Sattvic", "Other"),
  dressStyle: opts("Traditional", "Indian Casual", "Western", "Formal", "Designer", "Simple"),
};
