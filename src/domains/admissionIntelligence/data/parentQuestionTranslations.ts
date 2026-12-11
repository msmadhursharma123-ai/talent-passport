export type ParentQuestionLanguage = "en" | "hi";

export const parentQuestionTranslations = {
  titles: {
    "Why are you considering changing schools?": "आप स्कूल बदलने के बारे में क्यों सोच रहे हैं?",
    "What is missing in your current school?": "आपके वर्तमान स्कूल में किस चीज़ की कमी है?",
    "What matters most when choosing a school?": "स्कूल चुनते समय आपके लिए सबसे ज़्यादा क्या महत्वपूर्ण है?",
  },
  options: {
    "I want better academic performance and stronger learning outcomes for my child.": "मैं अपने बच्चे के बेहतर शैक्षणिक प्रदर्शन और सीखने के अच्छे परिणाम चाहता/चाहती हूँ।",
    "I feel my child is not receiving enough individual attention and support.": "मुझे लगता है कि मेरे बच्चे को पर्याप्त व्यक्तिगत ध्यान और सहयोग नहीं मिल रहा है।",
    "I want my child to develop confidence, communication and overall personality.": "मैं चाहता/चाहती हूँ कि मेरे बच्चे में आत्मविश्वास, संवाद कौशल और समग्र व्यक्तित्व का विकास हो।",
    "I am looking for a safer, more disciplined and supportive school environment.": "मैं अधिक सुरक्षित, अनुशासित और सहयोगी स्कूल का वातावरण चाहता/चाहती हूँ।",
    "Due to a relocation, family circumstances or dissatisfaction with the current arrangement, I need a better-suited school.": "स्थान परिवर्तन, पारिवारिक परिस्थितियों या वर्तमान व्यवस्था से असंतुष्टि के कारण मुझे अधिक उपयुक्त स्कूल चाहिए।",
    "Better teaching quality, academic support and conceptual understanding.": "बेहतर शिक्षण गुणवत्ता, शैक्षणिक सहयोग और विषयों की स्पष्ट समझ।",
    "More personal attention, regular teacher interaction and understanding of my child's needs.": "अधिक व्यक्तिगत ध्यान, शिक्षकों से नियमित बातचीत और मेरे बच्चे की ज़रूरतों की समझ।",
    "More opportunities in sports, competitions, creativity, leadership and extracurricular activities.": "खेल, प्रतियोगिताओं, रचनात्मकता, नेतृत्व और पाठ्येतर गतिविधियों के अधिक अवसर।",
    "Better communication, confidence-building, discipline and emotional development.": "बेहतर संवाद, आत्मविश्वास का विकास, अनुशासन और भावनात्मक विकास।",
    "Better infrastructure, facilities, transport, safety or overall school management.": "बेहतर बुनियादी सुविधाएँ, परिवहन, सुरक्षा और स्कूल प्रबंधन।",
    "Strong academics, qualified teachers and consistent academic results.": "मज़बूत पढ़ाई, योग्य शिक्षक और लगातार अच्छे शैक्षणिक परिणाम।",
    "Individual attention, student care and a supportive teacher-student relationship.": "व्यक्तिगत ध्यान, विद्यार्थियों की देखभाल और शिक्षक-विद्यार्थी के बीच सहयोगपूर्ण संबंध।",
    "Holistic development, confidence, communication, leadership and practical skills.": "समग्र विकास, आत्मविश्वास, संवाद कौशल, नेतृत्व और व्यावहारिक कौशल।",
    "Safety, discipline, values and a positive learning environment.": "सुरक्षा, अनुशासन, अच्छे संस्कार और सकारात्मक सीखने का वातावरण।",
    "Affordable fees, convenient location, transport and good overall value for money.": "उचित फीस, सुविधाजनक स्थान, परिवहन और खर्च के अनुसार अच्छा मूल्य।",
  },
  other: "अन्य",
  otherPrompt: "कृपया अपना कारण बताएं",
  otherPlaceholder: "अपना कारण लिखें",
  headings: {
    selections: "अभिभावक द्वारा चुने गए विकल्प",
    priorities: "पहचानी गई प्राथमिकताएँ",
    noSelections: "इस आवेदन के लिए अभिभावक की कोई प्राथमिकता दर्ज नहीं की गई।",
    noPriorities: "चुने गए विकल्पों से कोई विशेष प्राथमिकता नहीं पहचानी जा सकी।",
  },
  priorityLabels: {
    "Academic improvement": "शैक्षणिक सुधार",
    "Individual attention": "व्यक्तिगत ध्यान",
    "Confidence development": "आत्मविश्वास का विकास",
    "Safety and discipline": "सुरक्षा और अनुशासन",
    "Facilities, convenience and value": "सुविधाएँ, सहूलियत और उचित मूल्य",
    "Family circumstances and school fit": "पारिवारिक परिस्थितियाँ और उपयुक्त स्कूल",
  },
} as const;

export function translateParentQuestionText(value: string, language: ParentQuestionLanguage): string {
  if (language !== "hi") return value;
  return (parentQuestionTranslations.options as Record<string, string>)[value] ??
    (parentQuestionTranslations.titles as Record<string, string>)[value] ??
    value;
}
