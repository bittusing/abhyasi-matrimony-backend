/**
 * Hindi push notifications, by their English text. `patterns` cover texts with a name in them.
 * A text missing here is sent in English (admins' announcements are sent as written).
 * Draft by machine, to be checked by a native speaker.
 */
module.exports = {
  texts: {
    "Profile viewed!": "किसी ने आपकी प्रोफ़ाइल देखी!",
    "Someone visited your profile. Find out who's interested in you!": "किसी ने आपकी प्रोफ़ाइल देखी। देखिए कौन आपमें रुचि रखता है!",
    "Your profile is verified!": "आपकी प्रोफ़ाइल वेरिफ़ाई हो गई!",
    "Log in to see your matches.": "अपने मैच देखने के लिए लॉग इन करें।",
    "You got a Super Interest!": "आपको सुपर इंटरेस्ट मिला!",
    "Someone likes your profile a lot. See who it is!": "किसी को आपकी प्रोफ़ाइल बहुत पसंद आई। देखिए कौन है!",
    "Interest received!": "नई रुचि मिली!",
    "You've received a new interest on your profile. Check it out now!": "आपकी प्रोफ़ाइल पर नई रुचि आई है। अभी देखें!",
    "Interest accepted!": "रुचि स्वीकार हुई!",
    "An interest you sent has been accepted.": "आपकी भेजी हुई रुचि स्वीकार कर ली गई है।",
    "Interest declined!": "रुचि अस्वीकार हुई",
    "An interest you sent has been declined. Keep searching for your match!": "आपकी भेजी हुई रुचि अस्वीकार कर दी गई। अपना मैच ढूँढते रहें!",
    "Contact shared with you!": "आपके साथ नंबर साझा किया गया!",
    "A member has shared their phone number with you. Open the app to see it.": "एक सदस्य ने आपके साथ अपना फ़ोन नंबर साझा किया है। देखने के लिए ऐप खोलें।",
    "Photo request": "फ़ोटो का अनुरोध",
    "A member would like to see your photo. Add one to get more replies.": "एक सदस्य आपकी फ़ोटो देखना चाहते हैं। ज़्यादा जवाब पाने के लिए फ़ोटो जोड़ें।",
    "Reminder received": "रिमाइंडर मिला",
    "Horoscope request": "कुंडली का अनुरोध",
    "A member would like to match kundlis with you. Add your time and place of birth.": "एक सदस्य आपसे कुंडली मिलाना चाहते हैं। अपने जन्म का समय और स्थान जोड़ें।",
    "Tap to read and reply.": "पढ़ने और जवाब देने के लिए टैप करें।",
    "You got the verified Gold Badge!": "आपको वेरिफ़ाइड गोल्ड बैज मिल गया!",
    "Your ID proof is approved. Members now see the badge on your profile.": "आपका ID प्रूफ़ स्वीकार हो गया। अब सदस्यों को आपकी प्रोफ़ाइल पर बैज दिखेगा।",
    "Your ID proof was not approved": "आपका ID प्रूफ़ स्वीकार नहीं हुआ",
    "Open Edit Profile to see why and send it again.": "कारण देखने और दोबारा भेजने के लिए Edit Profile खोलें।",
  },
  patterns: [
    [/^New message from (.+)$/, "$1 का नया संदेश"],
    [/^(.+) sent you a reminder about their interest\. Respond now!$/, "$1 ने अपनी रुचि के बारे में रिमाइंडर भेजा है। अभी जवाब दें!"],
  ],
};
