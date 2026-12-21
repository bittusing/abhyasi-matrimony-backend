/**
 * Hindi texts the server builds for the app's screens (match filter chips and the filter panel), by their English text.
 * Option names from drop-down lists are named elsewhere (lookups.hi.js). Draft by machine, to be checked.
 */
module.exports = {
  texts: {
    // Smart filters and activity
    "Smart filters": "स्मार्ट फ़िल्टर", "Self profiles": "खुद बनाई प्रोफ़ाइल", "Active today": "आज एक्टिव", "Paid profiles": "पेड प्रोफ़ाइल",
    "Verified": "वेरिफ़ाइड", "With photos": "फ़ोटो वाली प्रोफ़ाइल", "Just joined": "नए सदस्य", "Online now": "अभी ऑनलाइन",
    "Viewed by me": "मेरी देखी हुई", "Shortlisted": "शॉर्टलिस्ट की हुई", "Active in last week": "पिछले हफ़्ते एक्टिव",
    "Active in last month": "पिछले महीने एक्टिव", "Active in last 2 months": "पिछले 2 महीनों में एक्टिव",
    // Filter titles
    "Family based out of": "परिवार कहाँ से है", "Profile posted by": "प्रोफ़ाइल किसने बनाई", "Activity on site": "साइट पर एक्टिविटी",
    "Religion": "धर्म", "Mother tongue": "मातृभाषा", "Caste group": "जाति समूह", "Caste": "जाति", "Country": "देश", "State": "राज्य",
    "City": "शहर", "Income": "आय", "Employed in": "कार्यक्षेत्र", "Education": "शिक्षा", "Occupation": "पेशा", "Photo": "फ़ोटो",
    "Height": "लंबाई", "Age": "उम्र", "Diet": "खान-पान", "Marital status": "वैवाहिक स्थिति", "Have children": "बच्चे हैं",
    "Horoscope": "कुंडली", "Manglik": "मांगलिक", "Residential status": "निवास की स्थिति", "Income in rupees": "आय (रुपये में)",
    "Income in dollars": "आय (डॉलर में)",
    // Choices
    "All": "सभी", "Doesn't matter": "कोई फ़र्क नहीं पड़ता", "With photo": "फ़ोटो के साथ", "With horoscope": "कुंडली के साथ",
    "Yes": "हाँ", "No": "नहीं", "Others": "अन्य",
    // Education groups
    "Engineering & Design": "इंजीनियरिंग और डिज़ाइन", "Computers": "कंप्यूटर", "Finance & Commerce": "फ़ाइनेंस और कॉमर्स",
    "Management": "मैनेजमेंट", "Arts, Science & Teaching": "कला, विज्ञान और शिक्षण", "Law": "क़ानून", "Medicine": "चिकित्सा",
    "Doctorate": "डॉक्टरेट",
  },
  patterns: [
    [/^From (.+)$/, "$1 से"],
    [/^(\d+) years$/, "$1 वर्ष"],
  ],
};
