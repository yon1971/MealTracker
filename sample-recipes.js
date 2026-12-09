// Built-in sample recipes in GreySheet style (weighed portions in oz, no sugar, flour, grains or starch).
// They live in code, not in the database: every user sees them and can copy one into "my recipes".
const MEAL_NOTE = 'ארוחה במבנה קבוע: 4 oz חלבון, 6 oz ירק מבושל, 6 oz סלט, 1 כף שומן. הכל נשקל אחרי הבישול. בלי סוכר, קמח, דגנים ועמילן.';

const SAMPLE_GROUPS = [
  { key: 'breakfast', title: '🌅 ארוחות בוקר' },
  { key: 'lunch', title: '☀️ ארוחות צהריים / ערב' },
  { key: 'dinner', title: '🌙 עוד ארוחות ערב' },
];

const SAMPLE_RECIPES = [
  // ----- Breakfast -----
  {
    slug: 'eggs-strawberries',
    group: 'breakfast',
    name: 'ביצים עם תותים',
    description: 'ארוחת בוקר: חלבון, פרי ושומן.',
    ingredients: '2 ביצים\n6 oz תותים\n1 כף שמן זית (להכנת הביצים)',
    instructions: 'מטגנים או מקשקשים את הביצים בכף שמן הזית.\nשוקלים 6 oz תותים שטופים ומגישים לצד הביצים.',
  },
  {
    slug: 'yogurt-blueberries',
    group: 'breakfast',
    name: 'יוגורט עם אוכמניות',
    description: 'ארוחת בוקר: חלבון ופרי.',
    ingredients: '1 כוס (8 oz) יוגורט טבעי בלי סוכר\n6 oz אוכמניות',
    instructions: 'שוקלים את היוגורט לקערה.\nמוסיפים 6 oz אוכמניות מעל. בלי גרנולה ובלי ממתיק.',
  },
  {
    slug: 'cottage-melon',
    group: 'breakfast',
    name: 'קוטג\' עם מלון',
    description: 'ארוחת בוקר: חלבון ופרי.',
    ingredients: '4 oz קוטג\'\n6 oz מלון חתוך לקוביות',
    instructions: 'שוקלים 4 oz קוטג\' לצלחת.\nשוקלים 6 oz מלון ומגישים לצד.',
  },

  // ----- Lunch / dinner (from the sample menus) -----
  {
    slug: 'grilled-chicken-broccoli',
    group: 'lunch',
    name: 'חזה עוף בגריל עם ברוקולי',
    description: MEAL_NOTE,
    ingredients: '4 oz חזה עוף\n6 oz ברוקולי\n6 oz סלט ירקות (מלפפון, עגבנייה, פלפל)\n1 כף שמן זית\nמלח, פלפל, פפריקה',
    instructions: 'מתבלים את החזה במלח, פלפל ופפריקה וצולים במחבת פסים או בגריל עד שהוא עשוי.\nמאדים את הברוקולי 5-7 דקות.\nקוצצים סלט ומתבלים בכף שמן הזית ומעט לימון.\nשוקלים כל רכיב לפני ההגשה.',
  },
  {
    slug: 'baked-salmon-green-beans',
    group: 'lunch',
    name: 'סלמון אפוי עם שעועית ירוקה',
    description: MEAL_NOTE,
    ingredients: '4 oz פילה סלמון\n6 oz שעועית ירוקה\n6 oz סלט חסה ומלפפון\n1 כף טחינה גולמית\nלימון, מלח, שום',
    instructions: 'אופים את הסלמון עם מלח ולימון ב-200 מעלות כ-15 דקות.\nמאדים או מקפיצים את השעועית עם שום (בלי שמן נוסף).\nמכינים סלט חסה ומלפפון ומזלפים עליו את כף הטחינה הגולמית עם לימון ומים.',
  },
  {
    slug: 'beef-patties-zucchini',
    group: 'lunch',
    name: 'קציצות בקר עם קישואים צלויים',
    description: MEAL_NOTE,
    ingredients: '4 oz בשר בקר טחון (בלי לחם ובלי פירורים)\n6 oz קישואים\n6 oz סלט כרוב\n1 כף אבוקדו (כמנת השומן)\nמלח, פלפל, כמון, פטרוזיליה קצוצה',
    instructions: 'לשים את הבשר עם התבלינים והפטרוזיליה בלבד ויוצרים קציצות.\nצולים את הקציצות במחבת או בתנור עד שהן עשויות.\nחותכים את הקישואים לפרוסות וצולים בתנור.\nמכינים סלט כרוב עם לימון ומלח ומגישים עם האבוקדו.',
  },
  {
    slug: 'tuna-eggplant',
    group: 'lunch',
    name: 'טונה במים עם חציל קלוי',
    description: MEAL_NOTE,
    ingredients: '4 oz טונה במים (מסוננת)\n6 oz חציל\n6 oz סלט עגבניות ובצל\n1 כף שמן זית\nמלח, פלפל, לימון',
    instructions: 'קולים את החציל על להבה או בתנור עד שהוא רך, מקלפים ושוקלים 6 oz.\nמסננים את הטונה היטב.\nקוצצים עגבניות ובצל ומתבלים בכף שמן הזית, מלח ולימון.',
  },

  // ----- More dinners -----
  {
    slug: 'paprika-thighs-cauliflower',
    group: 'dinner',
    name: 'פרגיות בפפריקה עם כרובית צלויה',
    description: MEAL_NOTE,
    ingredients: '4 oz פרגיות (משקל אחרי בישול)\n6 oz כרובית\n6 oz סלט עלים ירוקים\n1 כף שמן זית\nפפריקה, שום כתוש, מלח',
    instructions: 'משפשפים את הפרגיות בפפריקה, שום ומלח ואופים ב-200 מעלות כ-30 דקות.\nמפרקים את הכרובית לפרחים וצולים באותו תנור עד שהיא משחימה.\nמתבלים את סלט העלים בכף שמן הזית ולימון.',
  },
  {
    slug: 'lemon-fish-asparagus',
    group: 'dinner',
    name: 'פילה דג לבן בלימון עם אספרגוס',
    description: MEAL_NOTE,
    ingredients: '4 oz פילה מושט או בקלה\n6 oz אספרגוס או קישואים\n6 oz סלט פלפלים צבעוניים\n1 כף שמן זית\nלימון, שום, שמיר',
    instructions: 'מניחים את הדג בתבנית עם לימון, שום ושמיר ואופים ב-200 מעלות כ-12 דקות.\nמאדים את האספרגוס 4-5 דקות.\nפורסים פלפלים צבעוניים ומתבלים בכף שמן הזית.',
  },
  {
    slug: 'sirloin-mushrooms',
    group: 'dinner',
    name: 'סטייק סינטה עם פטריות ובצל',
    description: MEAL_NOTE,
    ingredients: '4 oz סטייק סינטה (משקל אחרי צלייה)\n6 oz פטריות ובצל\n6 oz סלט ירקות קצוץ\n1 כף שמן זית\nמלח גס, פלפל שחור, טימין',
    instructions: 'צולים את הסטייק במחבת חמה מאוד 3-4 דקות לכל צד ונותנים לו לנוח.\nמקפיצים את הפטריות והבצל באותה מחבת עם טימין ומעט מים (השמן הולך לסלט).\nקוצצים סלט ומתבלים בכף שמן הזית.',
  },
  {
    slug: 'shakshuka',
    group: 'dinner',
    name: 'שקשוקה',
    description: MEAL_NOTE,
    ingredients: 'ביצים במשקל 4 oz (בערך 2 ביצים גדולות)\n6 oz עגבניות ופלפל אדום (משקל הרוטב)\n6 oz סלט מלפפונים וחסה\n1 כף שמן זית\nשום, כמון, פפריקה, מלח',
    instructions: 'מאדים שום ופלפל קצוץ בכף שמן הזית, מוסיפים עגבניות קצוצות (או מרוסקות בלי סוכר) ותבלינים ומבשלים 10 דקות.\nשוברים את הביצים לתוך הרוטב, מכסים ומבשלים עד שהחלבון מתייצב.\nמגישים עם סלט מלפפונים וחסה בלימון ומלח. בלי לחם.',
  },
  {
    slug: 'turkey-stuffed-peppers',
    group: 'dinner',
    name: 'פלפלים ממולאים בהודו טחון',
    description: MEAL_NOTE,
    ingredients: '4 oz הודו טחון (בלי אורז)\n6 oz פלפלים ועגבניות (הפלפלים עצמם והרוטב)\n6 oz סלט ירוק\n1 כף שמן זית\nבצל, פטרוזיליה, בהרט, מלח',
    instructions: 'מערבבים את ההודו עם בצל ופטרוזיליה קצוצים ותבלינים.\nממלאים פלפלים חצויים, מניחים בסיר על עגבניות מרוסקות ומבשלים מכוסה כ-40 דקות.\nשוקלים 4 oz מילוי ו-6 oz פלפל ורוטב. מגישים עם סלט ירוק בכף שמן הזית.',
  },
  {
    slug: 'turkey-breast-cabbage',
    group: 'dinner',
    name: 'חזה הודו בגריל עם כרוב מאודה',
    description: MEAL_NOTE,
    ingredients: '4 oz חזה הודו\n6 oz כרוב ובצל\n6 oz סלט מלפפונים ושמיר\n1 כף טחינה גולמית\nמלח, פלפל, כורכום',
    instructions: 'צולים את חזה ההודו במחבת פסים עד שהוא עשוי ופורסים.\nמאדים כרוב ובצל פרוסים עם כורכום ומעט מים עד שהם רכים.\nמכינים סלט מלפפונים ושמיר ומזלפים עליו את כף הטחינה הגולמית עם לימון.',
  },
  {
    slug: 'fish-patties-broccoli',
    group: 'dinner',
    name: 'קציצות דג עם ברוקולי וכרובית',
    description: MEAL_NOTE,
    ingredients: '4 oz דג טחון (בלי פירורי לחם ובלי מצה)\n6 oz ברוקולי וכרובית\n6 oz סלט עגבניות ומלפפונים\n1 כף שמן זית\nכוסברה, שום, מלח, פלפל',
    instructions: 'לשים את הדג עם כוסברה, שום ותבלינים ויוצרים קציצות.\nאופים בתבנית עם נייר אפייה ב-190 מעלות כ-20 דקות, או מבשלים ברוטב עגבניות בלי סוכר.\nמאדים ברוקולי וכרובית ומגישים עם סלט מתובל בכף שמן הזית.',
  },
  {
    slug: 'chicken-livers-green-beans',
    group: 'dinner',
    name: 'כבד עוף עם בצל ושעועית ירוקה',
    description: MEAL_NOTE,
    ingredients: '4 oz כבד עוף\n6 oz שעועית ירוקה ובצל\n6 oz סלט חסה ועגבניות\n1 כף שמן זית\nמלח, פלפל שחור',
    instructions: 'מטגנים בצל פרוס בכף שמן הזית עד שהוא שחום, מוסיפים את הכבד וצולים 2-3 דקות לכל צד.\nמאדים את השעועית הירוקה.\nמכינים סלט חסה ועגבניות בלימון ומלח.',
  },
];

const findSample = (slug) => SAMPLE_RECIPES.find((r) => r.slug === slug);

module.exports = { SAMPLE_RECIPES, SAMPLE_GROUPS, findSample };
