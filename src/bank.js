// 문제 은행: 서베이 주제, 돌발 주제, 롤플레이, 어드밴스.
// 공개된 시험 구성(묘사 → 루틴 → 경험, 롤플레이, 비교/이슈)을 따라 직접 쓴 문항입니다.
// 롤플레이를 여는 문장처럼 OPIc에서 정해진 듯 쓰이는 안내 문구는 다른 모의고사와 겹칠 수 있습니다.

// 서베이에서 고를 수 있는 주제. 각 주제마다 3문항 콤보(묘사 → 루틴/습관 → 과거 경험).
export const SURVEY_TOPICS = {
  movies: {
    label: '영화 보기',
    questions: [
      'You indicated in the survey that movies are one of your hobbies. Which genres do you never get tired of, and which actor or director would you call your favorite? Give me your reasons.',
      'Imagine that you are seeing a film this Friday evening. Based on your usual habits, how would the evening go, from choosing the film to getting back home?',
      'Which film has stayed in your mind longer than any other? Describe the first time you watched it, the scene you remember best, and the effect it had on you.',
    ],
  },
  music: {
    label: '음악 감상',
    questions: [
      'You indicated that music is part of your life. Describe the sound and the artists you are into these days, and explain what draws you to them.',
      'At what moments of the day do you put on music? Explain how you choose the songs and what you listen with, such as headphones or a speaker.',
      'Think about how your taste in music has changed over the years. What kind of music did you like when you were younger, and how is it different from now?',
    ],
  },
  park: {
    label: '공원 가기',
    questions: [
      'You said that you go to the park. Describe your favorite park. Where is it, what does it look like, and what can people do there?',
      'Take me along on one of your ordinary park visits. How do you get there, how do you spend the time, and when do you decide to leave?',
      'Something surprising can happen even in a quiet park. Tell me about a time that happened to you, starting with what you were doing just before it.',
    ],
  },
  jogging: {
    label: '조깅 / 걷기',
    questions: [
      'You indicated that you jog or walk for exercise. Describe your favorite route. What do you pass on the way, and why does it suit you?',
      'How do you fit jogging or walking into your week? Explain how you get ready, how you set your pace, and how you cool down.',
      'Tell me about how you first started jogging or walking. Why did you start, and how has it changed your life since then?',
    ],
  },
  cafe: {
    label: '카페 가기',
    questions: [
      'You indicated that you spend time in cafes. If a friend asked you to recommend one, which would it be? Describe its interior, its mood, and what it is known for.',
      'Some people work in cafes, and others just chat. What about you? Tell me how a normal cafe visit goes, starting from the moment you order.',
      'Tell me about a cafe visit that did not turn out to be an ordinary one. What started it, how did the people around you act, and how do you look back on it now?',
    ],
  },
  domestic_travel: {
    label: '국내 여행',
    questions: [
      'You indicated that you like to travel within your country. Where do you like to go, and why do you like those places?',
      'Tell me about how you usually prepare for a trip. What do you do before you leave, and what do you pack?',
      'Of all the trips you have taken inside your country, which one would you like to repeat? Tell me what you did there and which moment was the best.',
    ],
  },
  home_vacation: {
    label: '집에서 보내는 휴가',
    questions: [
      'You said that you stay home for your vacations. What makes home a good place to rest, and how do you fill those free days?',
      'Who do you like to spend time with when you are on vacation at home? What do you do together?',
      'Tell me about a vacation at home that went differently from the others. What had you planned to do, and how did you really spend the time?',
    ],
  },
  cooking: {
    label: '요리하기',
    questions: [
      'You indicated that you cook. What is your signature dish? Describe its taste, its ingredients, and the people you like to make it for.',
      'Describe the process of making one of your favorite dishes, step by step, from shopping for ingredients to serving it.',
      'Tell me about a time when something went wrong while you were cooking. What happened and how did you handle it?',
    ],
  },
  home: {
    label: '집 / 거주지',
    questions: [
      'I would like to know where you live. Describe your home to me. What does it look like, and how many rooms does it have? Which room do you like the most?',
      'What do you usually do at home on weekdays and on weekends? Describe your typical day at home from morning to night.',
      'Tell me about any changes that have happened to your home since you first moved in. What was it like before, and what has changed?',
    ],
  },
  overseas_travel: {
    label: '해외 여행',
    questions: [
      'You indicated that you like to travel abroad. Which countries or cities have you visited? Describe one of those places in detail.',
      'What do you usually do when you travel overseas? Tell me about the kinds of things you like to do and see in other countries.',
      'Traveling abroad is full of surprises. Tell me about one that you did not see coming, and explain how you got through it.',
    ],
  },
  shopping: {
    label: '쇼핑하기',
    questions: [
      'You said that you like shopping. Where do you usually go shopping? Describe the store or shopping area you like the most.',
      'Are you a planner or an impulse buyer? Explain how you shop, from noticing that you need something to carrying it home.',
      'Think of a purchase that you are very glad about or deeply regret. How did you come to buy it, and what happened after that?',
    ],
  },
  concert: {
    label: '콘서트 보기',
    questions: [
      'You indicated that you go to concerts. Which artists or styles of music do you prefer to see live, and what is the venue you know best like?',
      'Walk me through a typical concert day for you. How do you get your ticket, when do you leave home, and what do you do once the show is over?',
      'Think of one concert that you still talk about with your friends. Who was on stage, what was the atmosphere like, and what made that night stand out?',
    ],
  },
  performance: {
    label: '공연 보기',
    questions: [
      'You said that you enjoy plays, musicals, or other shows. What type of show appeals to you the most? Describe a theater you have been to.',
      'How do you choose which show to see, and how do you spend the hours before and after it?',
      'Tell me about a show that surprised you, in a good way or a bad way. What did you expect, and what actually happened?',
    ],
  },
  museum: {
    label: '박물관 가기',
    questions: [
      'You indicated that you visit museums. Pick one that you know well and describe the building, the rooms, and the most interesting items on display.',
      'When you visit a museum, how do you usually look around? Explain what you do from the entrance to the gift shop.',
      'Tell me about a museum visit that taught you something new. When did you go, what caught your eye, and how did it change the way you think?',
    ],
  },
  camping: {
    label: '캠핑하기',
    questions: [
      'You said that you go camping. Tell me about your favorite campsite. What surrounds it, and what facilities are available there?',
      'What equipment do you take when you camp, and how do you divide the work of setting up, cooking, and cleaning?',
      'Camping does not always go as planned. Describe a camping trip when you ran into trouble, such as bad weather or missing equipment, and explain how it ended.',
    ],
  },
  beach: {
    label: '해변 가기',
    questions: [
      'You indicated that you like the beach. Describe the beach you know best, including the sand, the water, and the area around it.',
      'How do you spend a whole day at the beach? Start from the time you get there and tell me what you do until you go home.',
      'Tell me about a day at the beach that you remember clearly. Who was with you, and what happened that made it different from other days?',
    ],
  },
  sports_watch: {
    label: '스포츠 관람',
    questions: [
      'You said that you watch sports. Which sport do you follow most closely, and what is so exciting about it? Describe your favorite team or athlete.',
      'Do you prefer watching games at the stadium or on a screen? Explain how you usually watch a game and what you eat or do during it.',
      'Describe the most dramatic game you have ever watched. How did it start, what was the turning point, and how did the crowd react at the end?',
    ],
  },
  tv: {
    label: 'TV / 리얼리티쇼 시청',
    questions: [
      'You indicated that you watch TV or reality shows. Introduce one show you are into. What is the format, and who appears in it?',
      'Tell me about your viewing habits. When do you watch, on which device, and do you do anything else at the same time?',
      'Was there ever an episode or a show that you could not stop thinking about? Tell me the story and how you felt when it finished.',
    ],
  },
  games: {
    label: '게임하기',
    questions: [
      'You said that you play games. Choose one game you enjoy and explain how it works to someone who has never played it.',
      'How does gaming fit into your week? Tell me when you play, for how long, and with whom.',
      'Tell me about a game you will always remember because of how it ended. What was at stake, and what did you do in the final moments?',
    ],
  },
  sns: {
    label: 'SNS에 글 올리기',
    questions: [
      'You indicated that you post on social media. Which service do you use the most, and what does your page look like?',
      'Explain what you normally do before you post something online. How do you pick the picture, write the text, and reply to comments?',
      'Tell me about a post, by you or by someone else, that got an unexpected reaction. What was it, and what happened afterward?',
    ],
  },
  drive: {
    label: '드라이브하기',
    questions: [
      'You said that you like going for drives. Describe a road that you love to drive on or ride along. What can you see on the way?',
      'What do you do to get ready for a drive, and how do you spend the time in the car?',
      'Tell me about a drive that turned into an adventure. Did you get lost, have car trouble, or discover a new place? Tell me the whole story.',
    ],
  },
  news: {
    label: '뉴스 보기 / 듣기',
    questions: [
      'You indicated that you follow the news. Where do you get your news, and which sections do you pay the most attention to?',
      'At what points of the day do you check the news? Describe how you decide which stories to read fully and which ones to skip.',
      'Tell me about a news event that shocked or moved you. Where were you when you heard about it, and what did you do next?',
    ],
  },
  instrument: {
    label: '악기 연주하기',
    questions: [
      'You said that you play a musical instrument. What does your instrument look and sound like, and what made you choose it?',
      'Describe one of your practice sessions. How do you warm up, what do you work on, and how do you finish?',
      'Tell me about a time you played in front of other people. How did you prepare, and did everything go the way you wanted?',
    ],
  },
  singing: {
    label: '혼자 노래 부르기',
    questions: [
      'You indicated that you like to sing. What songs suit your voice, and where do you feel most comfortable singing?',
      'How do you learn a new song? Explain each step until you can sing it without looking at the words.',
      'Tell me about a time when singing led to a funny, embarrassing, or touching moment. What happened?',
    ],
  },
  reading: {
    label: '독서',
    questions: [
      'You said that you read as a hobby. What genres are on your bookshelf, and which writer would you recommend to me? Explain why.',
      'Describe your reading habits. Where do you sit, do you use paper books or a device, and how do you find your next book?',
      'Tell me about a book that changed your mind about something. What did you believe before, and how was it different after you read it?',
    ],
  },
  pets: {
    label: '애완동물 기르기',
    questions: [
      'You indicated that you have a pet. Introduce your pet to me. Tell me about its appearance, its character, and its favorite spot at home.',
      'What does looking after your pet involve on an ordinary day, from the morning until you go to bed?',
      'Tell me about a time your pet got into trouble or made everyone laugh. How did it begin, and what did you do?',
    ],
  },
  drawing: {
    label: '그림 그리기',
    questions: [
      'You said that you draw. What subjects do you like to draw, and what tools or materials do you use?',
      'Take me through the process of making one drawing, from the blank page to the finished work.',
      'Tell me about a drawing that means a lot to you. When did you make it, who saw it, and what did they say?',
    ],
  },
  photo: {
    label: '사진 촬영하기',
    questions: [
      'You indicated that photography is one of your hobbies. What do you enjoy photographing, and what equipment do you use for it?',
      'Suppose you go out to take pictures on a day off. How do you choose the place, and what do you do with the images when you come home?',
      'Tell me the story behind the best picture you have ever taken. What was going on around you at that moment?',
    ],
  },
  stocks: {
    label: '주식 투자하기',
    questions: [
      'You said that you invest in stocks. What kinds of companies interest you, and what made you begin investing?',
      'How do you follow the market during a normal week? Explain how you decide that it is time to buy or sell.',
      'Tell me about an investment that did not go the way you expected. What did you do about it, and what would you do differently now?',
    ],
  },
  yoga: {
    label: '요가',
    questions: [
      'You indicated that you do yoga. Describe the place where you practice and tell me which poses you find easy or difficult.',
      'What happens in one of your yoga sessions? Tell me about it from putting down the mat to the final rest.',
      'Tell me about a day when yoga really helped your body or your mind. What had happened before, and how did you feel afterward?',
    ],
  },
  gym: {
    label: '헬스',
    questions: [
      'You said that you go to the gym. What is your gym like? Tell me about the layout, the machines, and the people who go there.',
      'How do you organize your workouts through the week? Explain which exercises you do and in what order.',
      'Tell me about a goal you set for yourself at the gym. How did you work toward it, and did you reach it?',
    ],
  },
  swimming: {
    label: '수영',
    questions: [
      'You indicated that you swim. Tell me about the pool or the water where you swim most often, and explain which stroke you like best.',
      'What do you do from the moment you walk into the pool building until you leave? Include the changing room and your warm-up.',
      'Tell me about how you learned to swim. Who taught you, was there a scary moment, and when did you finally feel confident?',
    ],
  },
  cycling: {
    label: '자전거',
    questions: [
      'You said that you ride a bicycle. Describe your bicycle and the path you ride on most often.',
      'What do you check before a ride, and what do you usually do along the way and after you get back?',
      'Tell me about a ride that was much harder or much better than you expected. What happened on the road?',
    ],
  },
  hiking: {
    label: '하이킹 / 트레킹',
    questions: [
      'You indicated that you go hiking. Describe a trail you would recommend. How steep is it, and what can hikers see from the top?',
      'Tell me what you put in your backpack for a hike and how you pace yourself from the bottom to the top.',
      'Tell me about a hike when something did not go smoothly. Were you tired, lost, or caught in the rain? Explain how you got through it.',
    ],
  },
  ball_sports: {
    label: '축구 / 농구 / 야구',
    questions: [
      'You said that you play a team sport. Which one is it? Describe where you play and explain the basic rules to me.',
      'How do you and your teammates usually get together for a game? Tell me what you do before, during, and after it.',
      'Tell me about a match you played in that you are proud of or still regret. What was the score, and what part did you play?',
    ],
  },
  racket_sports: {
    label: '배드민턴 / 테니스 / 탁구',
    questions: [
      'You indicated that you play a racket sport. Which one do you play, what gear do you need, and what does the court or table look like?',
      'Who do you normally play against, and how does a session go from warming up to the last point?',
      'Tell me about the toughest opponent you have ever faced. How did the game go, and what did you learn from it?',
    ],
  },
  domestic_trip: {
    label: '국내 출장',
    questions: [
      'You said that you take business trips within your country. Which city do you visit for work, and what is it like there?',
      'How is your schedule organized on a business trip? Tell me what you do from leaving home to finishing the last meeting.',
      'Tell me about a business trip in your country when your plans suddenly changed. What was the reason, and how did you handle your work?',
    ],
  },
  overseas_trip: {
    label: '해외 출장',
    questions: [
      'You indicated that you travel to other countries for work. Describe one city you went to on business and the place where you worked or met people.',
      'What do you need to prepare before you fly to another country for work? Explain how you handle documents, packing, and meetings.',
      'Tell me about a moment on an overseas business trip when language or culture caused a misunderstanding. How was it settled?',
    ],
  },
  home_improvement: {
    label: '주거 개선',
    questions: [
      'You said that you like to improve your home. Which part of your home have you worked on, and how does it look now?',
      'When you want to change something at home, how do you plan it, get the materials, and do the work?',
      'Tell me about a home project that took more time or money than you had planned. What went wrong, and were you happy with the result?',
    ],
  },
  volunteer: {
    label: '자원봉사하기',
    questions: [
      'You indicated that you volunteer. Tell me about the group you help, the place where you work, and the people you meet there.',
      'What are your duties when you volunteer? Explain them in order, from your arrival to the end of your shift.',
      'Tell me about a person you met through volunteering whom you will not forget. What did you do together, and what did it mean to you?',
    ],
  },
  writing: {
    label: '글쓰기',
    questions: [
      'You said that you like to write. What do you write about, and who gets to read it?',
      'How do you go from a first idea to a finished text? Describe where you write and how you correct your work.',
      'Tell me about a time when something you wrote had an effect on another person. What did you write, and how did that person respond?',
    ],
  },
  work: {
    label: '직장 / 업무',
    questions: [
      'You indicated that you work. What does your organization do, and what is your own role in it? Describe the place where you work.',
      'Tell me how a regular working day goes, including your first task in the morning, your lunch break, and the way you finish the day.',
      'Tell me about a time when you had to meet a difficult deadline or fix a mistake at work. What steps did you take, and what was the result?',
    ],
  },
  school: {
    label: '학교 / 수업',
    questions: [
      'You said that you are a student. Describe your campus and tell me about your major or the subject you like the most.',
      'What does a normal day at school look like for you? Tell me about your classes, your breaks, and how you study afterward.',
      'Tell me about a group project or an exam that was especially stressful. What made it hard, and how did it turn out?',
    ],
  },
};

// 서베이에서 고르지 않아도 출제되는 돌발 주제.
export const UNEXPECTED_TOPICS = [
  {
    label: '재활용',
    questions: [
      'I would like to know about recycling in your country. How do people recycle, and what kinds of items do they separate?',
      'Tell me about how you recycle at home. What is the process, and how often do you take out the recyclables?',
      'Tell me about a time when you were confused about how to throw something away, or when someone complained about the trash. How was it sorted out?',
    ],
  },
  {
    label: '은행',
    questions: [
      'What is the bank branch near your home like? Tell me about the building, the counters, the machines, and the people who work there.',
      'What do you usually do when you visit a bank? Describe the steps from the moment you walk in.',
      'Tell me about a time when a simple visit to the bank became complicated. What caused the trouble, and how did you leave in the end?',
    ],
  },
  {
    label: '날씨 / 계절',
    questions: [
      'Describe the weather and seasons in your country. Which season do you like the most, and why?',
      'How has the weather in your country changed compared to when you were a child?',
      'Tell me about a day when you were caught in terrible weather. Where were you, how did you stay safe, and what did you have to give up?',
    ],
  },
  {
    label: '집안일',
    questions: [
      'Who does what in your household when it comes to chores? Tell me which chores are yours and what they involve.',
      'Choose one chore that you do regularly and explain how you do it, step by step.',
      'Tell me about a time you forgot or refused to do a chore. What problem did it cause, and how was it solved?',
    ],
  },
  {
    label: '휴대폰',
    questions: [
      'Describe the cell phone you have now. Which features do you depend on the most?',
      'How do you use your phone from the time you wake up until you go to sleep?',
      'Tell me about a time when you could not use your phone, for example because it was lost, broken, or out of power. How did you manage?',
    ],
  },
  {
    label: '인터넷',
    questions: [
      'What kinds of websites or apps are most popular in your country, and why do people like them?',
      'Tell me about the things you take care of online in a typical week.',
      'Tell me about a time when the internet helped you out of a difficult situation, or got you into one. What happened?',
    ],
  },
  {
    label: '대중교통',
    questions: [
      'What are the options for getting around your city? Describe the one that people use the most.',
      'Explain how you get from your home to a place you visit often. Include every part of the trip.',
      'Tell me about a trip on a bus, train, or subway that went wrong. What did you do to reach your destination?',
    ],
  },
  {
    label: '호텔',
    questions: [
      'What are hotels in your country like? Tell me about the rooms, the service, and the surroundings.',
      'When you arrive at a hotel, what do you do first, and what do you do before you check out?',
      'Tell me about a stay at a hotel that was better or worse than you had imagined. What was the reason?',
    ],
  },
  {
    label: '외식 / 음식점',
    questions: [
      'What kinds of restaurants are common in your neighborhood? Describe one that you would take a visitor to.',
      'How do you and your friends or family decide where to eat, and what usually happens during the meal?',
      'Tell me about a meal at a restaurant that did not go well, or one that was perfect. What was served, and how did the staff treat you?',
    ],
  },
  {
    label: '건강',
    questions: [
      'What does a healthy lifestyle mean to people in your country? Describe what they eat and how they exercise.',
      'What do you do each week to take care of your own health?',
      'Tell me about a time you were sick or injured. How did it happen, and what did you do to recover?',
    ],
  },
  {
    label: '패션 / 옷',
    questions: [
      'How do people in your country dress for work, for school, and on weekends?',
      'How do you decide what to wear in the morning, and how do you take care of your clothes?',
      'Tell me about a time you wore the wrong clothes for an occasion, or found the perfect outfit. What happened?',
    ],
  },
  {
    label: '명절',
    questions: [
      'Which holiday is the most important in your country? Explain its meaning and the food people share.',
      'How does your family get ready for a big holiday, and what does each person do?',
      'Tell me about a holiday from your childhood that you remember well. What was special about that year?',
    ],
  },
  {
    label: '가구 / 가전제품',
    questions: [
      'Describe the furniture in the room where you spend the most time. Which piece is your favorite?',
      'Which home appliance do you use the most, and how does it help you in your daily life?',
      'Tell me about a time you bought furniture or an appliance and had a problem with it. How did you deal with the store?',
    ],
  },
  {
    label: '모임 / 파티',
    questions: [
      'What do people in your country do when they get together to celebrate something?',
      'If you are the host of a small party, how do you get everything ready?',
      'Tell me about a get-together that turned out differently from what you had planned. What did you and your guests do?',
    ],
  },
  {
    label: '동네 / 이웃',
    questions: [
      'What is the area around your home like? Describe the streets, the shops, and the people.',
      'How often do you see your neighbors, and what do you do when you meet them?',
      'Tell me about something interesting or unusual that happened in your neighborhood. How did people respond?',
    ],
  },
  {
    label: '지형 / 자연',
    questions: [
      'What does the landscape of your country look like? Tell me about its mountains, coast, and rivers.',
      'How do people in your country enjoy nature in their free time?',
      'Tell me about a place in nature that left you speechless. How did you get there, and what did you do?',
    ],
  },
  {
    label: '산업 / 회사',
    questions: [
      'Which industry is your country known for? Describe what it produces and who works in it.',
      'What products or services from that industry do you use in your own life, and how do you use them?',
      'Tell me about a product or a company that failed or succeeded in a surprising way. What do you remember about it?',
    ],
  },
  {
    label: '약속',
    questions: [
      'What kinds of appointments do people your age make, and where do they usually meet?',
      'How do you arrange an appointment and make sure that you do not forget it?',
      'Tell me about a time when someone did not show up, or when you were very late. How did you both feel, and what did you do?',
    ],
  },
  {
    label: '지역 축제',
    questions: [
      'Is there a festival that your region is known for? Describe the place, the season, and the main events.',
      'If you spend a day at a festival, what do you do from morning until evening?',
      'Tell me about a festival or street event where something unexpected happened. How did the people around you react?',
    ],
  },
  {
    label: '도서관',
    questions: [
      'Describe a library in your area. What does it look like, and what can visitors do there besides reading?',
      'What steps do you follow when you want to borrow and return a book?',
      'Tell me about a time when you urgently needed something at a library. Did you get it, and how?',
    ],
  },
];

// 롤플레이 세트: 11번 질문하기, 12번 문제 해결, 13번 관련 경험.
// banks: 이 서베이 주제를 고른 수험자에게 먼저 나온다. 비어 있으면 맞는 세트가 없을 때 쓴다.
export const ROLEPLAYS = [
  {
    label: '콘서트 예매',
    banks: ['concert', 'music'],
    questions: [
      'I would like to give you a situation and ask you to act it out. An orchestra is performing in your town, and you hope to take your parents. Phone the concert hall and ask three or four questions so that you can decide which seats to book.',
      'I am sorry, but there is a problem I need you to resolve. At the entrance, the staff member scans your tickets and says they were for yesterday. Your parents are waiting beside you. Explain how this could have happened, and propose two or three things the concert hall could do for you.',
      'That is the end of the situation. Tell me about a time when you mixed up a date or a time. How did you find out, and what did it cost you?',
    ],
  },
  {
    label: '호텔 예약',
    banks: [],
    questions: [
      'I would like you to act out a situation. You are planning to stay at a hotel. Call the hotel and ask three or four questions about the room and the facilities.',
      'I am sorry, but there is a problem. When you check in, the hotel says there is no record of your reservation. Explain the situation to the receptionist and offer two or three alternatives.',
      'That is the end of the situation. Have you ever had an unexpected problem while staying somewhere during a trip? Tell me what happened and how it turned out.',
    ],
  },
  {
    label: '카페 모임',
    banks: ['cafe'],
    questions: [
      'I would like to give you a situation and ask you to act it out. You are organizing a study group and would like to use the meeting room of a cafe. Phone the cafe and find out what you need to know by asking three or four questions.',
      'I am sorry, but there is a problem I need you to resolve. You get to the cafe and see that another group is already in the room you booked, and your members are on their way. Talk to the manager, describe your problem, and propose two or three ways to fix it.',
      'That is the end of the situation. Tell me about a time when a place you had booked was not available. What did you do instead?',
    ],
  },
  {
    label: '온라인 주문',
    banks: ['shopping'],
    questions: [
      'I would like to give you a situation and ask you to act it out. You saw a pair of shoes online, but the page does not give enough information. Call customer service and ask three or four questions before you order.',
      'I am sorry, but there is a problem I need you to resolve. The shoes were delivered, but the box contains two left shoes, and you need them for an event tomorrow. Call customer service, tell them what happened, and suggest two or three solutions.',
      'That is the end of the situation. Have you ever received something different from what you ordered? Explain what it was and how the matter ended.',
    ],
  },
  {
    label: '영화관',
    banks: ['movies'],
    questions: [
      'I would like to give you a situation and ask you to act it out. You are going to see a film with your cousin, who uses a wheelchair. Call the theater and ask three or four questions about seats, times, and access.',
      'I am sorry, but there is a problem I need you to resolve. The film has started, but the sound in the theater keeps cutting out. Find a member of staff, explain the trouble, and offer two or three suggestions.',
      'That is the end of the situation. Tell me about a time when something spoiled a movie or a show for you. How did you and the others deal with it?',
    ],
  },
  {
    label: '공연 관람',
    banks: ['concert', 'performance', 'music', 'singing', 'instrument'],
    questions: [
      'I would like to give you a situation and ask you to act it out. Your favorite band is coming to your city. Call the box office and ask three or four questions about the event.',
      'I am sorry, but there is a problem I need you to resolve. On the way to the show, you discover that you left the tickets at home and there is no time to go back. Call the box office, explain, and propose two or three ways you could still get in.',
      'That is the end of the situation. Have you ever forgotten something important on a big day? Tell me the story from start to finish.',
    ],
  },
  {
    label: '숙소 예약',
    banks: ['domestic_travel', 'overseas_travel', 'beach', 'camping'],
    questions: [
      'I would like to give you a situation and ask you to act it out. You would like to rent a guesthouse near the sea for a family trip. Call the owner and ask three or four questions about it.',
      'I am sorry, but there is a problem I need you to resolve. When you reach the guesthouse late at night, the door code does not work and it is getting cold. Call the owner, explain your situation, and suggest two or three things that could be done.',
      'That is the end of the situation. Tell me about a problem you had with a place to stay. How serious was it, and who helped you?',
    ],
  },
  {
    label: '출장 준비',
    banks: ['domestic_trip', 'overseas_trip'],
    questions: [
      'I would like to give you a situation and ask you to act it out. You are being sent to another city to meet a client. Call your colleague who went there last month and ask three or four questions to help you prepare.',
      'I am sorry, but there is a problem I need you to resolve. Your train has been delayed by three hours, so you will miss the meeting with the client. Call the client, explain, and offer two or three other ways to hold the meeting.',
      'That is the end of the situation. Tell me about a time when a delay ruined your schedule. What did you do to make up for it?',
    ],
  },
  {
    label: '친구와 운동 약속',
    banks: ['park', 'jogging', 'cycling', 'hiking', 'drive'],
    questions: [
      'I would like to give you a situation and ask you to act it out. A friend has invited you to join a charity walk next Sunday. Call your friend and ask three or four questions about the event.',
      'I am sorry, but there is a problem I need you to resolve. The night before the charity walk, you twist your ankle. Leave a message for your friend, tell them what happened, and suggest two or three ways you could still take part or help.',
      'That is the end of the situation. Tell me about a time you had to let someone down because of your health. How did that person take the news?',
    ],
  },
  {
    label: '운동 시설',
    banks: ['gym', 'yoga', 'swimming', 'racket_sports'],
    questions: [
      'I would like to give you a situation and ask you to act it out. A new fitness center has opened near you. Visit the front desk and ask three or four questions about membership.',
      'I am sorry, but there is a problem I need you to resolve. You find out that the center charged your card twice for the same month. Speak to the front desk, explain the mistake, and suggest two or three ways to settle it.',
      'That is the end of the situation. Have you ever been charged the wrong amount for something? Tell me how you noticed it and what happened next.',
    ],
  },
  {
    label: '박물관 단체 관람',
    banks: ['museum'],
    questions: [
      'I would like to give you a situation and ask you to act it out. You are planning a museum visit for a group of children. Call the museum and ask three or four questions about tours and tickets.',
      'I am sorry, but there is a problem I need you to resolve. Your group has arrived, but the guide who was going to lead the tour is out sick. Speak to the museum staff, explain why the tour matters to you, and suggest two or three other arrangements.',
      'That is the end of the situation. Tell me about a time when you were responsible for a group and something went wrong. How did you keep everyone calm?',
    ],
  },
  {
    label: '경기 관람',
    banks: ['sports_watch', 'ball_sports'],
    questions: [
      'I would like to give you a situation and ask you to act it out. You want to take your nephew to his first baseball game. Call the stadium and ask three or four questions about the game and the seats.',
      'I am sorry, but there is a problem I need you to resolve. You arrive at the stadium, but the game has been called off because of rain, and your nephew is very disappointed. Call the ticket desk, explain, and suggest two or three options.',
      'That is the end of the situation. Tell me about an outdoor plan of yours that was ruined by the weather. What did you end up doing?',
    ],
  },
  {
    label: '요리 재료',
    banks: ['cooking'],
    questions: [
      'I would like to give you a situation and ask you to act it out. You are going to cook for ten guests this weekend. Call a grocery store that delivers and ask three or four questions about its service.',
      'I am sorry, but there is a problem I need you to resolve. The delivery has arrived, but half of the ingredients are missing and your guests will come in two hours. Call the store, explain the urgency, and propose two or three solutions.',
      'That is the end of the situation. Tell me about a time when you had to change a menu or a plan at the last minute. How did your guests or family react?',
    ],
  },
  {
    label: '카메라 빌리기',
    banks: ['photo', 'drawing', 'sns'],
    questions: [
      'I would like to give you a situation and ask you to act it out. Your neighbor owns a professional camera, and you want to use it for a family event. Talk to your neighbor and ask three or four questions about it.',
      'I am sorry, but there is a problem I need you to resolve. After the event, you notice a long scratch on the lens of the camera. Go to your neighbor, admit what happened, and offer two or three ways to make it right.',
      'That is the end of the situation. Have you ever damaged something that belonged to someone else? Tell me how it happened and how you apologized.',
    ],
  },
  {
    label: '게임기 / 전자제품',
    banks: ['games', 'tv', 'news'],
    questions: [
      'I would like to give you a situation and ask you to act it out. You are thinking about buying a used tablet from an online seller. Call the seller and ask three or four questions about its condition and price.',
      'I am sorry, but there is a problem I need you to resolve. The day after you buy the tablet, the screen goes black and will not turn on. Call the seller, describe the problem, and suggest two or three fair solutions.',
      'That is the end of the situation. Tell me about an electronic device that stopped working when you needed it. How did you get through that day?',
    ],
  },
  {
    label: '서점 / 도서관',
    banks: ['reading', 'school'],
    questions: [
      'I would like to give you a situation and ask you to act it out. You need a textbook that is hard to find. Call a bookstore and ask three or four questions to see if they can help you.',
      'I am sorry, but there is a problem I need you to resolve. The bookstore promised that the textbook would arrive today, but it will now take another week, and your exam is in three days. Call the store, explain, and offer two or three alternatives.',
      'That is the end of the situation. Tell me about a time when you were not ready for a test or a presentation. What did you do?',
    ],
  },
  {
    label: '동물 병원',
    banks: ['pets'],
    questions: [
      'I would like to give you a situation and ask you to act it out. You are going away for a week and need someone to look after your pet. Call a pet hotel and ask three or four questions about its care.',
      'I am sorry, but there is a problem I need you to resolve. During your trip, the pet hotel says that your pet is not eating. Call the hotel back, tell them about your pet, and suggest two or three things they could try.',
      'That is the end of the situation. Tell me about a time when you worried about a pet, a friend, or a family member while you were away. What happened in the end?',
    ],
  },
  {
    label: '은행 카드',
    banks: ['stocks'],
    questions: [
      'I would like to give you a situation and ask you to act it out. You have decided to open an investment account. Call a bank and ask three or four questions about how it works.',
      'I am sorry, but there is a problem I need you to resolve. You try to log in to your new account, but it has been locked and you must send money today. Call the bank, explain why it is urgent, and propose two or three solutions.',
      'That is the end of the situation. Have you ever been locked out of an account or a building? Tell me how you got back in.',
    ],
  },
  {
    label: '사무실 회의',
    banks: ['work', 'volunteer', 'writing'],
    questions: [
      'I would like to give you a situation and ask you to act it out. Your company will move to a new office next month. Talk to the person in charge and ask three or four questions about the move.',
      'I am sorry, but there is a problem I need you to resolve. On the first day in the new office, your desk has no computer and you have an online meeting in thirty minutes. Call the support team, explain, and suggest two or three ways to solve it.',
      'That is the end of the situation. Tell me about a time when equipment failed right before something important. How did you handle the pressure?',
    ],
  },
  {
    label: '집 구하기',
    banks: ['home_vacation', 'home_improvement'],
    questions: [
      'I would like to give you a situation and ask you to act it out. Your lease ends soon, and an advertisement for a small house has caught your eye. Phone the owner and ask three or four questions to find out if it is right for you.',
      'I am sorry, but there is a problem I need you to resolve. A week after you move in, the heating stops working in the middle of winter. Call the building manager, describe the situation, and suggest two or three ways to deal with it tonight.',
      'That is the end of the situation. Tell me about something that broke in a place where you lived. How long did it take to repair, and what did you do until then?',
    ],
  },
];

// 어드밴스 문항: 14번 비교/변화, 15번 사회적 이슈. banks 규칙은 롤플레이와 같다.
export const ADVANCED = [
  {
    label: '기술',
    banks: [],
    questions: [
      'Compare the way people use technology today with the way they used it five or ten years ago. What are the biggest changes, and how have they affected daily life?',
      'Some people are worried about how much time young people spend on their smartphones. What concerns do people have about this issue, and what do you think should be done about it?',
    ],
  },
  {
    label: '주거',
    banks: [],
    questions: [
      'Talk about how housing in your country has changed over the years. How are homes today different from homes in the past?',
      'What are some issues or concerns that people in your country have about housing these days? Explain in detail.',
    ],
  },
  {
    label: '극장과 스트리밍',
    banks: ['movies', 'tv', 'performance'],
    questions: [
      'Think about how people watched films and shows when you were a child and how they watch them now. What has changed, and what has stayed the same?',
      'Some people believe that streaming services are hurting movie theaters. Why do they think so, and what could theaters do about it?',
    ],
  },
  {
    label: '음악 산업',
    banks: ['music', 'concert', 'singing', 'instrument'],
    questions: [
      'Compare the way people found and listened to new music in the past with the way they do it today. Give me specific examples.',
      'Concert tickets have become expensive, and some are resold at very high prices. What do people say about this problem, and how do you see it?',
    ],
  },
  {
    label: '도시와 공원',
    banks: ['park', 'jogging', 'cycling'],
    questions: [
      'How have public spaces for walking and exercise in your city changed since you were young? Compare them in detail.',
      'Walkers, cyclists, and people on electric scooters often share the same paths. What conflicts does this cause, and how should cities respond?',
    ],
  },
  {
    label: '카페 문화',
    banks: ['cafe'],
    questions: [
      'Compare the cafes of the past with the cafes you see today. How are the customers, the drinks, and the purpose of a visit different?',
      'Customers who study or work in cafes for many hours have become a topic of debate. What are the views on both sides, and what do you think?',
    ],
  },
  {
    label: '소비 습관',
    banks: ['shopping', 'stocks', 'home_improvement'],
    questions: [
      'How is the way your generation spends money different from the way your parents did? Explain the reasons for the difference.',
      'Fast delivery is convenient, but people worry about the workers and the waste it creates. Describe these concerns and what could be done about them.',
    ],
  },
  {
    label: '여행',
    banks: ['domestic_travel', 'overseas_travel', 'beach', 'museum', 'domestic_trip', 'overseas_trip'],
    questions: [
      'Compare planning a trip today with planning one twenty years ago. How have information, transportation, and costs changed?',
      'Residents of famous tourist areas sometimes complain about visitors. What are the causes of this tension, and how can it be reduced?',
    ],
  },
  {
    label: '캠핑 / 자연',
    banks: ['camping', 'hiking', 'drive'],
    questions: [
      'How has the way people enjoy the outdoors changed in your country? Compare the equipment, the places, and the reasons people go.',
      'As more people visit natural areas, damage and trash have become serious. Explain the problem and suggest how visitors and the government should act.',
    ],
  },
  {
    label: '식생활',
    banks: ['cooking'],
    questions: [
      'Compare the meals your family ate when you were little with the meals you eat now. Why did they change?',
      'Food prices have been going up in many places. How does this affect ordinary families, and how are they adapting?',
    ],
  },
  {
    label: '게임과 SNS',
    banks: ['games', 'sns', 'photo', 'drawing', 'writing'],
    questions: [
      'How have the ways young people have fun and share things with friends changed since you were a child?',
      'People disagree about whether children should have limits on games and social media. Explain the arguments and give your own opinion.',
    ],
  },
  {
    label: '뉴스와 책',
    banks: ['news', 'reading'],
    questions: [
      'Compare how people got information in the days of newspapers and printed books with how they get it now. What are the strong and weak points of each?',
      'False information spreads quickly online. Why is this a concern in your country, and how can people protect themselves?',
    ],
  },
  {
    label: '반려동물',
    banks: ['pets'],
    questions: [
      'How have attitudes toward pets changed in your country? Compare the role of animals in the home in the past and now.',
      'Neighbors sometimes argue about noise, safety, or cleaning up after pets. Describe these issues and explain what responsible owners should do.',
    ],
  },
  {
    label: '운동과 건강',
    banks: ['gym', 'yoga', 'swimming', 'racket_sports'],
    questions: [
      'How is the way people exercise today different from the way they did in the past? Talk about places, clothes, and technology.',
      'Many adults say they are too busy to exercise. What problems does this lead to, and how could workplaces or cities help?',
    ],
  },
  {
    label: '프로 스포츠',
    banks: ['sports_watch', 'ball_sports'],
    questions: [
      'Compare being a sports fan now with being a fan when you were younger. How have the games, the players, and the fans changed?',
      'Star athletes earn huge salaries, while others struggle. What do people say about this gap, and do you think it is fair?',
    ],
  },
  {
    label: '휴식과 여가',
    banks: ['home_vacation'],
    questions: [
      'How has the way people in your country spend their days off changed? Compare your parents\' holidays with your own.',
      'Many people find it hard to rest even when they are on vacation. Why does this happen, and what could employers or individuals do about it?',
    ],
  },
  {
    label: '일하는 방식',
    banks: ['work', 'volunteer'],
    questions: [
      'How has working life in your country changed over the last ten years? Compare working hours, offices, and relationships between coworkers.',
      'Some people fear that artificial intelligence will take over their jobs. Which jobs do they worry about, and what is your view?',
    ],
  },
  {
    label: '교육',
    banks: ['school'],
    questions: [
      'Compare the classrooms and teaching methods of your childhood with those of today. Which changes do you think are improvements?',
      'The pressure of exams and the cost of education are widely discussed. Explain how these affect students and families.',
    ],
  },
];
