export type ChallengeModule = 'six' | 'academic';
export type ChallengeTab = ChallengeModule;
export type ApplicantChoice = { applicant_uuid:string; student_name:string; age:number; admission_class:string; created_at:string; report_uuid:string; assessment_completed?:boolean };
export type SixGame = { key:string; title:string; dimension:string; scenario:string; prompt:string; options:{id:string;label:string;feedback:string}[] };
export type AcademicQuestion = { id:string; subject:string; kind:'mcq'|'one_word'|'fill_blank'|'true_false'; prompt:string; options?:string[]; difficulty:'foundation'|'core'|'advanced' };
export type ChallengeReport = { report_uuid:string; run_uuid:string; applicant_uuid:string; dna_report_uuid:string; module:'six'|'academic'; report_version:number|string; report_snapshot:any; created_at:string; dna_snapshot?:any };
export const CLASS_GROUPS = [
 {key:'1-3',label:'Classes 1–3',classes:['1st','2nd','3rd']},
 {key:'4-5',label:'Classes 4–5',classes:['4th','5th']},
 {key:'6-8',label:'Classes 6–8',classes:['6th','7th','8th']},
 {key:'9-10',label:'Classes 9–10',classes:['9th','10th']},
 {key:'11-12',label:'Classes 11–12',classes:['11th','12th']},
] as const;
export const SUBJECTS:Record<string,string[]> = {
 '1-3':['English','Hindi','Mathematics','EVS'],
 '4-5':['English','Hindi','Mathematics','Science'],
 '6-8':['English','Hindi','Mathematics','Science','Social Science','Computers'],
 '9-10':['English','Hindi','Mathematics','Science','Social Science','Computers','Sanskrit'],
 '11-12':['PCM','PCB','Commerce','Arts'],
};
export const SIX_GAMES:SixGame[] = [
 {key:'leadership',title:'Mission Captain',dimension:'Leadership',scenario:'Your team has three tasks and only one hour. Two teammates disagree about what to do first.',prompt:'What would you do first?',options:[{id:'a',label:'Listen to both views, agree on a priority and assign clear roles.',feedback:'You balanced listening, shared direction and accountability.'},{id:'b',label:'Choose the easiest task and ask everyone to follow you.',feedback:'A quick decision can help, but the team was not involved.'},{id:'c',label:'Wait until someone else decides.',feedback:'Leadership includes taking a constructive first step.'}]},
 {key:'collaboration',title:'Team Puzzle',dimension:'Collaboration',scenario:'Your group is building a bridge from paper. One member is quiet while others take over.',prompt:'How will you help the team?',options:[{id:'a',label:'Invite the quiet member to share an idea and combine everyone’s suggestions.',feedback:'You made space for every voice and combined contributions.'},{id:'b',label:'Let the fastest members finish it.',feedback:'Speed matters, but shared participation builds stronger teamwork.'},{id:'c',label:'Work alone to avoid disagreement.',feedback:'Collaboration means solving the challenge together.'}]},
 {key:'creativity',title:'Inventor Challenge',dimension:'Creativity',scenario:'You need to help classmates remember to switch off unused classroom lights, but you have no budget.',prompt:'Which idea would you try?',options:[{id:'a',label:'Create a playful reminder system and test which message works best.',feedback:'You generated and tested a practical new idea.'},{id:'b',label:'Copy a poster without checking whether it helps.',feedback:'A familiar approach can be a start; testing improves it.'},{id:'c',label:'Assume nothing can be done without money.',feedback:'Creativity looks for possibilities within constraints.'}]},
 {key:'critical-thinking',title:'Mystery Solver',dimension:'Critical Thinking',scenario:'A plant near the window is healthy; an identical plant in a dark corner is weak. You want to understand why.',prompt:'What is the best next step?',options:[{id:'a',label:'Compare light and watering while keeping other conditions similar.',feedback:'You proposed a fair comparison and checked evidence.'},{id:'b',label:'Decide immediately that the soil is bad.',feedback:'A conclusion needs evidence; several causes are possible.'},{id:'c',label:'Move every plant and change all conditions at once.',feedback:'This may change the outcome but will not reveal the cause.'}]},
 {key:'confidence',title:'Brave Attempt',dimension:'Confidence',scenario:'You have an idea to share in class, but you are worried you might make a mistake.',prompt:'What would you do?',options:[{id:'a',label:'Share the idea, even if it is not perfect, and learn from feedback.',feedback:'You showed a willingness to try and learn.'},{id:'b',label:'Practise once with a friend, then try when ready.',feedback:'Preparation is a useful step toward participation.'},{id:'c',label:'Stay silent so nobody can correct you.',feedback:'Mistakes can be useful evidence for growth.'}]},
 {key:'communication',title:'Story Exchange',dimension:'Communication',scenario:'A friend misunderstood your instructions for a group activity.',prompt:'How will you make your message clearer?',options:[{id:'a',label:'Explain the steps simply, ask them to repeat the plan, and listen to questions.',feedback:'You checked shared understanding and listened.'},{id:'b',label:'Repeat the same words more loudly.',feedback:'Repeating may help, but checking understanding is stronger.'},{id:'c',label:'Blame your friend for not listening.',feedback:'Respectful clarification is more effective than blame.'}]},
];
const Q=(id:string,subject:string,kind:AcademicQuestion['kind'],prompt:string,options?:string[]):AcademicQuestion=>({id,subject,kind,prompt,options,difficulty:'core'});
const bank:Record<string,AcademicQuestion[]>={
 '1-3':[
  Q('13e','English','mcq','Choose the word that rhymes with “cat”.',['hat','sun','pen']),
  Q('13h','Hindi','one_word','“दिन” का विलोम शब्द लिखिए।'),
  Q('13m','Mathematics','fill_blank','7 + 5 = ____'),
  Q('13v','EVS','true_false','Plants need sunlight to grow.')
 ],
 '4-5':[
  Q('45e','English','fill_blank','A naming word is called a ____.'),
  Q('45h','Hindi','mcq','“सुंदर” का विलोम चुनिए।',['कुरूप','मधुर','कोमल']),
  Q('45m','Mathematics','one_word','What is 9 × 8?'),
  Q('45s','Science','true_false','The Earth moves around the Sun.')
 ],
 '6-8':[
  Q('68e','English','mcq','Which is the correctly punctuated sentence?',['Where are you?','Where are you.','where are you!']),
  Q('68h','Hindi','one_word','“जल” का एक पर्यायवाची लिखिए।'),
  Q('68m','Mathematics','fill_blank','The sum of angles in a triangle is ____ degrees.'),
  Q('68s','Science','true_false','A material that allows electric current to pass is called a conductor.'),
  Q('68ss','Social Science','mcq','Which institution makes laws for India?',['Parliament','Supreme Court','Election Commission']),
  Q('68c','Computers','one_word','What does CPU stand for?')
 ],
 '9-10':[
  Q('910e','English','mcq','Choose the correct passive form: “The team won the match.”',['The match was won by the team.','The match is won by the team.','The match has win by the team.']),
  Q('910h','Hindi','one_word','“उन्नति” का विलोम लिखिए।'),
  Q('910m','Mathematics','fill_blank','If 3x = 21, x = ____.'),
  Q('910s','Science','true_false','In a series circuit, the same current passes through each component.'),
  Q('910ss','Social Science','mcq','The Preamble begins with which words?',['We, the people of India','India is a sovereign','The Parliament of India']),
  Q('910c','Computers','one_word','What does URL stand for?'),
  Q('910sa','Sanskrit','one_word','“फलम्” शब्द का अर्थ लिखिए।')
 ],
 '11-12:PCM':[
  Q('pcm1','Physics','mcq','What is the SI unit of electric current?',['ampere','volt','ohm']),
  Q('pcm2','Chemistry','one_word','What is the pH of a neutral solution at 25°C?'),
  Q('pcm3','Mathematics','fill_blank','The derivative of x² with respect to x is ____.')
 ],
 '11-12:PCB':[
  Q('pcb1','Physics','mcq','Which quantity is measured in ohms?',['Resistance','Power','Charge']),
  Q('pcb2','Chemistry','one_word','What is the chemical symbol for sodium?'),
  Q('pcb3','Biology','true_false','Mitochondria are involved in cellular energy release.')
 ],
 '11-12:Commerce':[
  Q('com1','Accountancy','mcq','Which account is debited when cash is received from a debtor?',['Cash account','Debtor account','Sales account']),
  Q('com2','Business Studies','one_word','Which function determines in advance what is to be done?'),
  Q('com3','Economics','true_false','Demand generally falls when price rises, other things remaining equal.'),
  Q('com4','Accountancy','fill_blank','Assets = Capital + ____.'),
  Q('com5','Business Studies','mcq','Which principle states that an employee should receive orders from one superior?',['Unity of command','Unity of direction','Scalar chain'])
 ],
 '11-12:Arts':[
  Q('art1','History','mcq','Which source is a primary historical source?',['A contemporary inscription','A modern textbook summary','A recent opinion blog']),
  Q('art2','Political Science','one_word','What is the minimum voting age in India?'),
  Q('art3','Geography','true_false','The Equator is at 0° latitude.'),
  Q('art4','English','fill_blank','Choose the correct conjunction: I wanted to go, ____ it was raining.'),
  Q('art5','Economics','mcq','A sustained general rise in prices is called what?',['Inflation','Deflation','Depreciation'])
 ]
};
export function academicQuestions(group:string,stream?:string):AcademicQuestion[]{return bank[group==='11-12'?`11-12:${stream||'PCM'}`:group]||[];}
export function groupForClass(value:string):string{return CLASS_GROUPS.find(g=>(g.classes as readonly string[]).includes(value))?.key||'1-3';}

export function sixGamesForGroup(group:string):SixGame[]{
 const variants:Record<string,{scenarios:string[];prompts:string[];options:string[][]}>= {
 '1-3':{
  scenarios:[
   'Your class is making a picture book. Everyone has a different idea for the first page.',
   'Your friends are building a block tower. One friend has not had a turn yet.',
   'Your class wants to keep the playground clean using things already available.',
   'One toy car rolls farther on a smooth floor than on a carpet. You want to know why.',
   'You want to read a line aloud, but you are afraid of saying a word incorrectly.',
   'Your friend did not understand the rules of your game.'
  ],
  prompts:['What could you do so the group can choose together?','How can you make sure everyone gets to help?','What simple idea could help your class keep the playground clean?','What could you change one at a time to find the reason?','What is a brave first step you could try?','How can you explain the game so your friend understands?'],
  options:[
   ['Ask everyone for an idea and choose one together.','Choose your own idea without asking anyone.','Stop the activity because ideas are different.'],
   ['Invite the friend to add the next block.','Let only the fastest builders continue.','Take the blocks and build alone.'],
   ['Make a friendly clean-playground reminder with classmates.','Wait for someone else to clean every time.','Hide the litter so it cannot be seen.'],
   ['Try the same car on each surface and compare.','Change the car and the floor at the same time.','Guess the reason without trying.'],
   ['Practise once, then try reading aloud.','Never read because a mistake is possible.','Ask someone else to do it every time.'],
   ['Show the steps slowly and ask your friend to try.','Say the rules louder without checking.','Tell your friend it is their fault.']
  ]
 },
 '4-5':{
  scenarios:[
   'Your group is preparing a short class presentation and cannot agree on the order.',
   'Your team is making a paper bridge and one member has not shared an idea.',
   'Your class wants to reduce waste during lunch without spending money.',
   'Two plants are growing differently. You want to find out what is causing it.',
   'You have an answer in class but are worried it may be wrong.',
   'A classmate misunderstood the instructions for a group activity.'
  ],
  prompts:['How will you help the group decide the presentation order?','What will you do to include the quiet team member?','Which low-cost idea could your class test first?','How can you compare the plants fairly?','How can you share your idea while staying open to correction?','How will you check that your classmate understood the instructions?'],
  options:[
   ['Hear each suggestion and agree on an order with the team.','Pick the order yourself and ignore other views.','Wait until the deadline passes.'],
   ['Ask the member for an idea and test it with the group.','Finish the bridge without asking them.','Tell them to watch instead of helping.'],
   ['Set up a reusable-lunch-item reminder and track results.','Ban lunch without asking anyone.','Assume waste cannot be reduced.'],
   ['Compare light and water while keeping other things similar.','Change soil, light and water together.','Decide the cause from one quick look.'],
   ['Explain your thinking and listen to feedback.','Stay silent to avoid being corrected.','Insist your answer must be right.'],
   ['Explain in short steps and ask them to repeat the plan.','Repeat the same words without listening.','Blame them for the misunderstanding.']
  ]
 },
 '6-8':{
  scenarios:[
   'Your team has three tasks and limited time. Two teammates disagree about priorities.',
   'Your group is designing a paper bridge while one member is being left out.',
   'You need a low-cost way to reduce unnecessary classroom electricity use.',
   'Two similar plants show different growth. You need to identify the likely cause.',
   'You want to present an idea but worry about criticism.',
   'A teammate misunderstood your plan and the group has started the wrong task.'
  ],
  prompts:['How would you align the team on a shared priority?','How would you bring the overlooked member into the design?','What small intervention would you prototype and measure?','What controlled comparison would help test your explanation?','How would you present the idea and respond to criticism?','How would you clarify the plan and restore shared understanding?'],
  options:[
   ['Hear the competing views, set a priority and assign roles.','Choose a task without consulting the team.','Avoid the decision and let time run out.'],
   ['Invite the member to propose and test a bridge feature.','Give all important work to the loudest members.','Remove the member from the group.'],
   ['Run a switch-off reminder trial and compare energy use.','Change every classroom rule at once.','Assume reminders cannot change behaviour.'],
   ['Control light and water variables and record growth.','Change several conditions in one trial.','Choose the first explanation that sounds right.'],
   ['Show evidence, invite questions and refine the proposal.','Avoid presenting until nobody can disagree.','Treat every question as a personal attack.'],
   ['Restate the goal, confirm roles and invite questions.','Repeat the same unclear message.','Continue with the wrong task to avoid discussion.']
  ]
 },
 '9-10':{
  scenarios:[
   'Your project team has competing deadlines and disagreement about resource allocation.',
   'A project member’s contribution is being overlooked during a group review.',
   'Design a practical, low-cost intervention to reduce school waste.',
   'A project result differs from the hypothesis. Decide how to test possible causes fairly.',
   'You need to defend an original idea while accepting that it may be challenged.',
   'Your instructions were interpreted differently by two project members.'
  ],
  prompts:['What decision process will make priorities and accountability clear?','How will you surface the missing contribution and rebalance participation?','How will you pilot the intervention and measure its effect?','Which controlled test would distinguish competing explanations?','How will you defend the evidence while remaining willing to revise?','How will you repair the communication gap and verify alignment?'],
  options:[
   ['Compare impact and urgency, then assign owners and checkpoints.','Allocate resources based only on personal preference.','Delay the decision until every conflict disappears.'],
   ['Invite the member to present their evidence and credit the work.','Ignore the contribution because the review is nearly over.','Claim the contribution for the group leader.'],
   ['Pilot a reuse system and measure waste before and after.','Launch a costly programme without a baseline.','Announce a target without assigning actions.'],
   ['Change one variable and repeat the measurement.','Change all variables and claim the result proves one cause.','Discard the result without examining the method.'],
   ['Present evidence, acknowledge limits and answer questions.','Reject all criticism before hearing it.','Withdraw the idea without explaining it.'],
   ['Restate the intended outcome, ask each person to confirm it.','Send the same message again without clarification.','Assume the misunderstanding will resolve itself.']
  ]
 },
 '11-12':{
  scenarios:[
   'You are coordinating a multidisciplinary team with conflicting priorities and a fixed deadline.',
   'Your team must integrate different specialist contributions into one deliverable.',
   'Propose a scalable, resource-conscious improvement for a real school problem.',
   'An observed outcome conflicts with your hypothesis. Choose a controlled way to test it.',
   'You must present an evidence-based proposal despite uncertainty and possible criticism.',
   'A stakeholder has misunderstood your proposal and acted on an incorrect assumption.'
  ],
  prompts:['How will you establish decision rights, milestones and trade-offs?','How will you integrate dissenting specialist perspectives into one outcome?','How will you test feasibility, impact and scalability before expansion?','How will you isolate variables and evaluate alternative explanations?','How will you communicate confidence, uncertainty and next steps?','How will you correct the misunderstanding and confirm stakeholder alignment?'],
  options:[
   ['Agree measurable priorities, assign accountable owners and review risks.','Centralize every task without considering specialist input.','Avoid trade-offs and let the deadline decide.'],
   ['Map dependencies, reconcile evidence and agree shared standards.','Choose one specialist view without reviewing alternatives.','Keep contributions separate even if they conflict.'],
   ['Run a measured pilot, assess cost and impact, then scale by evidence.','Scale immediately without testing assumptions.','Reject the idea because resources are limited.'],
   ['Design a controlled repeat test and document confounding factors.','Change multiple variables and infer one cause.','Ignore the unexpected result.'],
   ['Present the evidence, limitations and a plan to test open questions.','Claim certainty beyond the available evidence.','Avoid scrutiny by withholding the proposal.'],
   ['Clarify the decision, correct the record and confirm next actions.','Blame the stakeholder for misunderstanding.','Allow action to continue on the wrong assumption.']
  ]
 }
 };
 const v=variants[group]||variants['6-8'];
 return SIX_GAMES.map((game,index)=>({...game,scenario:v.scenarios[index],prompt:v.prompts[index],options:game.options.map((option,choice)=>({...option,label:v.options[index][choice]}))}));
}
