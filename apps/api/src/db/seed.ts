import { pathToFileURL } from 'node:url';
import { loadConfig, type AppConfig } from '../config.js';
import { createDb, toInt, type Db } from '../lib/db.js';
import { encryptSensitive, hashPassword, newId } from '../lib/security.js';
import { DEFAULT_HOURS } from '../lib/time.js';
import { migrate } from '../lib/migrate.js';
import { LedgerService } from '../services/ledger.js';
import { computeDeliveryFee, computeDriverPay, findZoneForDistance } from '../services/pricing.js';
import { haversineKm, roundKm } from '../lib/geo.js';
import { isOpenNow } from '../lib/time.js';

const DEMO_PASSWORD = 'ZimSuper#2026';

interface SeedOptionGroup {
  name: string;
  required?: boolean;
  min?: number;
  max?: number;
  options: Array<{ name: string; delta: number }>;
}

interface SeedItem {
  name: string;
  description: string;
  price: number;
  original?: number;
  image: string;
  available?: boolean;
  deal?: boolean;
  popular?: boolean;
  tags?: string[];
  prep?: number;
  groups?: SeedOptionGroup[];
}

interface SeedMenuCategory {
  name: string;
  items: SeedItem[];
}

interface SeedRestaurant {
  id: string;
  ownerId: string;
  vertical?: 'food' | 'groceries' | 'retail' | 'services' | 'parcel';
  name: string;
  slug: string;
  description: string;
  cuisines: string[];
  phone: string;
  email: string;
  address: string;
  suburb: string;
  lat: number;
  lng: number;
  status: 'approved' | 'pending';
  commission: number;
  prep: number;
  minOrder: number;
  radius: number;
  rating: number;
  ratingCount: number;
  featured?: boolean;
  cover: string;
  payoutMethod: string;
  payoutDetails: Record<string, string>;
  menu: SeedMenuCategory[];
}

function buildRestaurants(): SeedRestaurant[] {
  return [
    {
      id: 'rest-mbuya',
      ownerId: 'user-chido',
      name: "Mbuya's Kitchen",
      slug: 'mbuyas-kitchen',
      description: 'Slow-cooked Zimbabwean home food — sadza, dovi, muboora and road-runner chicken, made like Mbuya does.',
      cuisines: ['Zimbabwean', 'Home-style', 'Sadza'],
      phone: '+263242700101',
      email: 'orders@mbuya.co.zw',
      address: '14 King George Road',
      suburb: 'Avondale',
      lat: -17.7995,
      lng: 31.0395,
      status: 'approved',
      commission: 0.10,
      prep: 25,
      minOrder: 500,
      radius: 9,
      rating: 4.8,
      ratingCount: 86,
      featured: true,
      cover: '/images/food/sadza-stew.jpg',
      payoutMethod: 'ecocash',
      payoutDetails: { merchantCode: 'MBUYA001', accountName: 'Mbuya’s Kitchen Pvt Ltd', phone: '+263771000020' },
      menu: [
        {
          name: 'Sadza & Relishes',
          items: [
            {
              name: 'Sadza neMuriwo',
              description: 'Stone-ground mealie-meal sadza with slow-cooked leafy greens and tomato-onion relish.',
              price: 650,
              image: '/images/food/sadza-stew.jpg',
              popular: true,
              tags: ['sadza', 'traditional', 'vegetarian base'],
              groups: [
                { name: 'Sadza portion', required: true, min: 1, max: 1, options: [{ name: 'Regular', delta: 0 }, { name: 'Large', delta: 100 }] },
                { name: 'Add a protein', required: false, min: 0, max: 1, options: [{ name: 'Beef stew', delta: 350 }, { name: 'Road-runner chicken', delta: 300 }, { name: 'Fried tilapia', delta: 400 }] },
              ],
            },
            {
              name: 'Nyama yechidyo',
              description: 'Slow-cooked beef stew with tomatoes, onions and herbs. Served with your choice of starch.',
              price: 950,
              image: '/images/food/sadza-stew.jpg',
              popular: true,
              tags: ['beef', 'stew'],
              groups: [{ name: 'Choose a side', required: true, min: 1, max: 1, options: [{ name: 'Sadza', delta: 0 }, { name: 'Steamed rice', delta: 100 }] }],
            },
            {
              name: 'Huku neSadza',
              description: 'Free-range road-runner chicken stewed with tomato and onion, served with sadza.',
              price: 1000,
              image: '/images/food/chicken.jpg',
              tags: ['chicken', 'traditional'],
              groups: [{ name: 'Portion', required: true, min: 1, max: 1, options: [{ name: 'Half chicken', delta: 0 }, { name: 'Full chicken', delta: 350 }] }],
            },
            {
              name: 'Dovi neSadza',
              description: 'Rich peanut butter stew with vegetables and a hint of chilli, served with sadza.',
              price: 800,
              image: '/images/food/sadza-stew.jpg',
              tags: ['dovi', 'peanut', 'vegetarian'],
              groups: [{ name: 'Make it heartier', required: false, min: 0, max: 1, options: [{ name: 'Add chicken', delta: 300 }, { name: 'Add beef', delta: 350 }] }],
            },
            {
              name: 'Muboora neDovi',
              description: 'Pumpkin leaves cooked in peanut butter — a Zimbabwean classic side.',
              price: 600,
              image: '/images/food/sadza-stew.jpg',
              tags: ['muboora', 'vegetarian'],
            },
          ],
        },
        {
          name: 'Family Feasts',
          items: [
            {
              name: "Mbuya's Family Feast",
              description: 'Sadza, beef stew, road-runner chicken and greens for four. Save $6 when you order the feast.',
              price: 3200,
              original: 3800,
              image: '/images/food/sadza-stew.jpg',
              deal: true,
              popular: true,
              tags: ['meal deal', 'sharing'],
              prep: 35,
            },
          ],
        },
        {
          name: 'Drinks',
          items: [
            { name: 'Mazoe Orange Crush 500ml', description: 'Zimbabwe’s favourite orange squash, served chilled.', price: 180, image: '/images/food/drink.jpg', tags: ['drink'] },
            { name: 'Tanganda Tea', description: 'Freshly brewed local black tea with milk.', price: 120, image: '/images/food/coffee.jpg', tags: ['drink'] },
          ],
        },
      ],
    },
    {
      id: 'rest-braai',
      ownerId: 'user-tafara',
      name: 'Harare Braai Co.',
      slug: 'harare-braai-co',
      description: 'Flame-grilled beef, boerewors and peri-peri chicken, fired fresh over msasa coals.',
      cuisines: ['Braai', 'Grill', 'African'],
      phone: '+263242700102',
      email: 'orders@hararebraai.co.zw',
      address: '5 Lanark Road',
      suburb: 'Belgravia',
      lat: -17.786,
      lng: 31.043,
      status: 'approved',
      commission: 0.10,
      prep: 30,
      minOrder: 800,
      radius: 10,
      rating: 4.7,
      ratingCount: 64,
      cover: '/images/food/braai-platter.jpg',
      payoutMethod: 'bank',
      payoutDetails: { bank: 'CBZ Bank', accountName: 'Harare Braai Co', accountNumber: '0123456789012', branch: 'Belgravia' },
      menu: [
        {
          name: 'Flame-Grilled',
          items: [
            {
              name: 'Beef Braai Platter',
              description: '300g charcoal-grilled beef served with your choice of side and house relish.',
              price: 1450,
              image: '/images/food/braai-platter.jpg',
              popular: true,
              tags: ['beef', 'braai'],
              groups: [
                { name: 'Choose a side', required: true, min: 1, max: 1, options: [{ name: 'Sadza', delta: 0 }, { name: 'Chips', delta: 100 }, { name: 'Steamed rice', delta: 100 }] },
                { name: 'How would you like it cooked?', required: true, min: 1, max: 1, options: [{ name: 'Medium', delta: 0 }, { name: 'Medium well', delta: 0 }, { name: 'Well done', delta: 0 }] },
              ],
            },
            {
              name: 'Peri-Peri Half Chicken',
              description: 'Flame-grilled half chicken basted in house peri-peri sauce.',
              price: 900,
              image: '/images/food/chicken.jpg',
              tags: ['chicken', 'spicy'],
              groups: [{ name: 'Choose a side', required: true, min: 1, max: 1, options: [{ name: 'Chips', delta: 0 }, { name: 'Sadza', delta: 0 }, { name: 'Side salad', delta: 0 }] }],
            },
            {
              name: 'Goat Stew',
              description: 'Tender goat slow-cooked with tomatoes and onions. Served with sadza.',
              price: 1100,
              image: '/images/food/sadza-stew.jpg',
              tags: ['goat', 'traditional'],
            },
          ],
        },
        {
          name: 'Rolls & Combos',
          items: [
            {
              name: 'Boerewors Roll',
              description: 'Coiled beef-and-pork sausage in a soft roll with tomato relish.',
              price: 550,
              image: '/images/food/braai-platter.jpg',
              popular: true,
              tags: ['boerewors', 'quick bite'],
              groups: [{ name: 'Extras', required: false, min: 0, max: 2, options: [{ name: 'Cheddar cheese', delta: 80 }, { name: 'Fried onions', delta: 50 }, { name: 'Extra sausage', delta: 250 }] }],
            },
            {
              name: 'Braai Combo for 2',
              description: 'Beef platter, half peri-peri chicken, two sides and two Cokes. Save $4.',
              price: 2400,
              original: 2800,
              image: '/images/food/braai-platter.jpg',
              deal: true,
              popular: true,
              tags: ['meal deal', 'sharing'],
              prep: 35,
            },
          ],
        },
        {
          name: 'Drinks',
          items: [{ name: 'Coca-Cola 500ml', description: 'Ice-cold original Coke.', price: 150, image: '/images/food/drink.jpg', tags: ['drink'] }],
        },
      ],
    },
    {
      id: 'rest-nzou',
      ownerId: 'user-rumbi',
      name: 'Café Nzou',
      slug: 'cafe-nzou',
      description: 'All-day breakfast, proper coffee and light lunches in the heart of Alexandra Park.',
      cuisines: ['Café', 'Breakfast', 'Coffee'],
      phone: '+263242700103',
      email: 'hello@cafenzou.co.zw',
      address: '18 Ashbrittle Road',
      suburb: 'Alexandra Park',
      lat: -17.7835,
      lng: 31.054,
      status: 'approved',
      commission: 0.11,
      prep: 18,
      minOrder: 400,
      radius: 8,
      rating: 4.6,
      ratingCount: 41,
      cover: '/images/food/breakfast.jpg',
      payoutMethod: 'ecocash',
      payoutDetails: { merchantCode: 'NZOUCAFE', accountName: 'Café Nzou', phone: '+263771000022' },
      menu: [
        {
          name: 'Breakfast',
          items: [
            {
              name: 'Full Zimbabwean Breakfast',
              description: 'Two eggs, boerewors, baked beans, grilled tomato and toast.',
              price: 850,
              image: '/images/food/breakfast.jpg',
              popular: true,
              tags: ['breakfast'],
              groups: [{ name: 'Extras', required: false, min: 0, max: 3, options: [{ name: 'Extra egg', delta: 100 }, { name: 'Avocado', delta: 150 }, { name: 'Extra boerewors', delta: 200 }] }],
            },
            {
              name: 'Avocado Toast',
              description: 'Smashed avocado on toasted sourdough with chilli flakes and lemon.',
              price: 550,
              image: '/images/food/avocado-toast.jpg',
              tags: ['breakfast', 'vegetarian'],
              groups: [{ name: 'Add', required: false, min: 0, max: 2, options: [{ name: 'Poached egg', delta: 120 }, { name: 'Feta', delta: 100 }] }],
            },
            {
              name: 'Breakfast Deal',
              description: 'Full Zimbabwean Breakfast plus a regular cappuccino. Save $1.',
              price: 1050,
              original: 1150,
              image: '/images/food/breakfast.jpg',
              deal: true,
              tags: ['meal deal', 'breakfast'],
            },
          ],
        },
        {
          name: 'Light Meals',
          items: [
            {
              name: 'Chicken Mayo Sandwich',
              description: 'House chicken mayo on brown or white bread with a side.',
              price: 600,
              image: '/images/food/sandwich.jpg',
              tags: ['sandwich'],
              groups: [{ name: 'Choose a side', required: true, min: 1, max: 1, options: [{ name: 'Side salad', delta: 0 }, { name: 'Chips', delta: 150 }] }],
            },
            {
              name: 'Beef & Veg Pie',
              description: 'Flaky pastry pie with slow-braised beef and vegetables.',
              price: 350,
              image: '/images/food/sandwich.jpg',
              tags: ['pie'],
            },
          ],
        },
        {
          name: 'Coffee & Juice',
          items: [
            {
              name: 'Cappuccino',
              description: 'Double espresso with steamed milk and a velvety foam.',
              price: 300,
              image: '/images/food/coffee.jpg',
              popular: true,
              tags: ['coffee'],
              groups: [{ name: 'Milk & shots', required: false, min: 0, max: 2, options: [{ name: 'Oat milk', delta: 50 }, { name: 'Extra shot', delta: 60 }] }],
            },
            { name: 'Fresh Orange Juice', description: 'Freshly squeezed oranges, no added sugar.', price: 350, image: '/images/food/drink.jpg', tags: ['juice'] },
          ],
        },
      ],
    },
    {
      id: 'rest-curry',
      ownerId: 'user-priya',
      name: 'Avondale Curry House',
      slug: 'avondale-curry-house',
      description: 'Rich curries, fresh naan and biryani-style rice, cooked to order with authentic spices.',
      cuisines: ['Indian', 'Curry', 'Vegetarian'],
      phone: '+263242700104',
      email: 'orders@avondalecurry.co.zw',
      address: '101 King George Road',
      suburb: 'Avondale',
      lat: -17.801,
      lng: 31.036,
      status: 'approved',
      commission: 0.10,
      prep: 28,
      minOrder: 800,
      radius: 9,
      rating: 4.5,
      ratingCount: 33,
      cover: '/images/food/butter-chicken.jpg',
      payoutMethod: 'bank',
      payoutDetails: { bank: 'Steward Bank', accountName: 'Avondale Curry House', accountNumber: '1012345678901', branch: 'Avondale' },
      menu: [
        {
          name: 'Curries',
          items: [
            {
              name: 'Butter Chicken',
              description: 'Tandoori chicken simmered in a creamy tomato and butter gravy.',
              price: 1100,
              image: '/images/food/butter-chicken.jpg',
              popular: true,
              tags: ['chicken', 'curry'],
              groups: [{ name: 'Accompaniment', required: true, min: 1, max: 1, options: [{ name: 'Steamed rice', delta: 0 }, { name: 'Garlic naan', delta: 150 }, { name: 'Rice & naan', delta: 250 }] }],
            },
            {
              name: 'Beef Rogan Josh',
              description: 'Slow-cooked beef in aromatic Kashmiri chilli and yoghurt gravy.',
              price: 1150,
              image: '/images/food/curry.jpg',
              tags: ['beef', 'curry'],
              groups: [{ name: 'Accompaniment', required: true, min: 1, max: 1, options: [{ name: 'Steamed rice', delta: 0 }, { name: 'Garlic naan', delta: 150 }, { name: 'Rice & naan', delta: 250 }] }],
            },
            {
              name: 'Dal Makhani',
              description: 'Black lentils slow-cooked overnight with butter and cream.',
              price: 800,
              image: '/images/food/curry.jpg',
              tags: ['vegetarian', 'curry'],
              groups: [{ name: 'Accompaniment', required: true, min: 1, max: 1, options: [{ name: 'Steamed rice', delta: 0 }, { name: 'Garlic naan', delta: 150 }, { name: 'Rice & naan', delta: 250 }] }],
            },
          ],
        },
        {
          name: 'Breads, Rice & Drinks',
          items: [
            { name: 'Garlic Naan', description: 'Tandoor-baked flatbread brushed with garlic butter.', price: 200, image: '/images/food/curry.jpg', tags: ['bread'] },
            { name: 'Mango Lassi', description: 'Chilled yoghurt drink with ripe mango.', price: 350, image: '/images/food/drink.jpg', tags: ['drink'] },
            { name: 'Curry Night Deal', description: 'Two curries, steamed rice and garlic naan. Save $3.50.', price: 2200, original: 2550, image: '/images/food/butter-chicken.jpg', deal: true, popular: true, tags: ['meal deal', 'sharing'] },
          ],
        },
      ],
    },
    {
      id: 'rest-borrowdale',
      ownerId: 'user-kudzai',
      name: 'Borrowdale Bites',
      slug: 'borrowdale-bites',
      description: 'Juicy burgers, stone-baked pizzas and thick shakes — perfect for family nights in Borrowdale.',
      cuisines: ['Burgers', 'Pizza', 'Fast food'],
      phone: '+263242700105',
      email: 'orders@borrowdalebites.co.zw',
      address: 'Shop 12, Sam Levy’s Village',
      suburb: 'Borrowdale',
      lat: -17.756,
      lng: 31.083,
      status: 'approved',
      commission: 0.12,
      prep: 22,
      minOrder: 700,
      radius: 10,
      rating: 4.6,
      ratingCount: 52,
      cover: '/images/food/pizza.jpg',
      payoutMethod: 'bank',
      payoutDetails: { bank: 'Stanbic Bank', accountName: 'Borrowdale Bites', accountNumber: '9140001234567', branch: 'Borrowdale' },
      menu: [
        {
          name: 'Burgers',
          items: [
            {
              name: 'Zimbabwe Super App Signature Beef Burger',
              description: '200g flame-grilled beef patty, cheddar, lettuce, tomato and house sauce in a brioche bun.',
              price: 850,
              image: '/images/food/burger.jpg',
              popular: true,
              tags: ['burger', 'beef'],
              groups: [
                { name: 'Choose a side', required: true, min: 1, max: 1, options: [{ name: 'Chips', delta: 0 }, { name: 'Onion rings', delta: 100 }, { name: 'Side salad', delta: 0 }] },
                { name: 'Extras', required: false, min: 0, max: 3, options: [{ name: 'Cheddar cheese', delta: 80 }, { name: 'Streaky bacon', delta: 120 }, { name: 'Avocado', delta: 100 }] },
              ],
            },
            {
              name: 'Peri Chicken Burger',
              description: 'Grilled chicken breast, peri-peri mayo, slaw and tomato.',
              price: 800,
              image: '/images/food/burger.jpg',
              tags: ['burger', 'chicken'],
              groups: [{ name: 'Choose a side', required: true, min: 1, max: 1, options: [{ name: 'Chips', delta: 0 }, { name: 'Side salad', delta: 0 }] }],
            },
          ],
        },
        {
          name: 'Pizza & Deals',
          items: [
            {
              name: 'Margherita Pizza',
              description: 'Tomato, mozzarella and fresh basil on a stone-baked base.',
              price: 900,
              image: '/images/food/pizza.jpg',
              tags: ['pizza', 'vegetarian'],
              groups: [{ name: 'Add toppings', required: false, min: 0, max: 3, options: [{ name: 'Pepperoni', delta: 180 }, { name: 'Mushrooms', delta: 100 }, { name: 'Extra cheese', delta: 120 }] }],
            },
            {
              name: 'BBQ Chicken Pizza',
              description: 'Grilled chicken, red onion, peppers and smoky BBQ sauce.',
              price: 1200,
              image: '/images/food/pizza.jpg',
              popular: true,
              tags: ['pizza', 'chicken'],
            },
            {
              name: 'Family Pizza & Wings Deal',
              description: 'Large BBQ chicken pizza, 8 peri-peri wings and a 1.5L Coke. Save $5.',
              price: 2600,
              original: 3100,
              image: '/images/food/wings.jpg',
              deal: true,
              popular: true,
              tags: ['meal deal', 'sharing'],
              prep: 30,
            },
          ],
        },
        {
          name: 'Shakes & Drinks',
          items: [
            {
              name: 'Chocolate Milkshake',
              description: 'Thick chocolate shake with vanilla ice cream and cream.',
              price: 450,
              image: '/images/food/milkshake.jpg',
              tags: ['shake'],
              groups: [{ name: 'Flavour', required: true, min: 1, max: 1, options: [{ name: 'Chocolate', delta: 0 }, { name: 'Strawberry', delta: 0 }, { name: 'Vanilla', delta: 0 }] }],
            },
            { name: 'Still Water 500ml', description: 'Chilled still water.', price: 100, image: '/images/food/drink.jpg', tags: ['drink'] },
          ],
        },
      ],
    },
    {
      id: 'rest-eastgate',
      ownerId: 'user-danai',
      name: 'Eastgate Express',
      slug: 'eastgate-express',
      description: 'Quick lunches, pies and wraps for the CBD crowd. Application awaiting Zimbabwe Super App approval.',
      cuisines: ['Quick bites', 'Takeaway'],
      phone: '+263242700106',
      email: 'danai@eastgateexpress.co.zw',
      address: 'Eastgate Mall, Robert Mugabe Road',
      suburb: 'Harare Central',
      lat: -17.8295,
      lng: 31.052,
      status: 'pending',
      commission: 0.12,
      prep: 15,
      minOrder: 300,
      radius: 5,
      rating: 0,
      ratingCount: 0,
      cover: '/images/food/sandwich.jpg',
      payoutMethod: 'ecocash',
      payoutDetails: { merchantCode: 'EGEXPRESS', accountName: 'Eastgate Express', phone: '+263771000026' },
      menu: [],
    },
    // ---------- Groceries ----------
    {
      id: 'rest-sparkle',
      ownerId: 'user-tatenda',
      vertical: 'groceries',
      name: 'Sparkle Fresh Market',
      slug: 'sparkle-fresh-market',
      description: 'Weekly household shopping, fresh produce, meat and essentials delivered from Avondale.',
      cuisines: ['Supermarket', 'Fresh Produce', 'Essentials'],
      phone: '+263242700111',
      email: 'orders@sparklefresh.co.zw',
      address: '22 Sam Levy Road',
      suburb: 'Borrowdale',
      lat: -17.761,
      lng: 31.081,
      status: 'approved',
      commission: 0.10,
      prep: 20,
      minOrder: 1000,
      radius: 12,
      rating: 4.7,
      ratingCount: 52,
      featured: true,
      cover: '/images/verticals/groceries.svg',
      payoutMethod: 'bank',
      payoutDetails: { bank: 'FBC Bank', accountName: 'Sparkle Fresh Market', accountNumber: '0123456789013', branch: 'Borrowdale' },
      menu: [
        {
          name: 'Fresh Produce',
          items: [
            { name: 'Tomatoes (1 kg)', description: 'Ripe vine tomatoes, hand-picked daily.', price: 280, image: '/images/verticals/groceries.svg', tags: ['vegetables'] },
            { name: 'Fresh Spinach Bunch', description: 'Locally grown rapini / spinach.', price: 150, image: '/images/verticals/groceries.svg', tags: ['greens'] },
            { name: 'Avocados (Pack of 4)', description: 'Creamy Hass avocados ready to eat.', price: 450, image: '/images/food/avocado-toast.jpg', tags: ['fruit'] },
          ],
        },
        {
          name: 'Meat & Poultry',
          items: [
            { name: 'Beef Mince (1 kg)', description: 'Lean locally sourced beef mince.', price: 950, image: '/images/food/braai-platter.jpg', tags: ['beef'] },
            { name: 'Chicken Pieces (1 kg)', description: 'Fresh chicken portions, chilled.', price: 780, image: '/images/food/chicken.jpg', tags: ['chicken'] },
          ],
        },
        {
          name: 'Pantry & Essentials',
          items: [
            { name: 'Mealie Meal 2 kg', description: 'Stone-ground white mealie meal.', price: 390, image: '/images/verticals/groceries.svg', tags: ['staples'] },
            { name: 'Cooking Oil 1 L', description: 'Pure sunflower cooking oil.', price: 340, image: '/images/verticals/groceries.svg', tags: ['pantry'] },
            { name: 'Household Cleaning Pack', description: 'Dish soap, laundry powder and disinfectant.', price: 1250, image: '/images/verticals/groceries.svg', tags: ['household'] },
          ],
        },
      ],
    },
    {
      id: 'rest-mbare',
      ownerId: 'user-sipho',
      vertical: 'groceries',
      name: 'Mbare Butchery & Greens',
      slug: 'mbare-butchery-greens',
      description: 'Neighbourhood butchery and fresh greens market — quality cuts at local prices.',
      cuisines: ['Butchery', 'Fresh Produce', 'Local Market'],
      phone: '+263242700112',
      email: 'hello@mbaregreens.co.zw',
      address: 'Matapi Road',
      suburb: 'Mbare',
      lat: -17.842,
      lng: 31.039,
      status: 'approved',
      commission: 0.10,
      prep: 25,
      minOrder: 800,
      radius: 12,
      rating: 4.6,
      ratingCount: 31,
      cover: '/images/verticals/groceries.svg',
      payoutMethod: 'ecocash',
      payoutDetails: { merchantCode: 'MBAREGREENS', accountName: 'Mbare Butchery & Greens', phone: '+263771000041' },
      menu: [
        {
          name: 'Butchery',
          items: [
            { name: 'Beef Steak (500 g)', description: 'Fresh sirloin cut to order.', price: 1100, image: '/images/food/braai-platter.jpg', tags: ['beef'] },
            { name: 'Boerewors (1 kg)', description: 'House-spiced boerewors coil.', price: 850, image: '/images/food/braai-platter.jpg', tags: ['sausage'] },
          ],
        },
        {
          name: 'Fresh Greens',
          items: [
            { name: 'Muriwo (1 kg)', description: 'Fresh leafy greens for sadza.', price: 200, image: '/images/verticals/groceries.svg', tags: ['greens'] },
            { name: 'Onions & Tomatoes Combo', description: '1 kg onions + 1 kg tomatoes.', price: 450, image: '/images/verticals/groceries.svg', tags: ['vegetables'] },
          ],
        },
      ],
    },
    // ---------- Retail & Shopping ----------
    {
      id: 'rest-stylehouse',
      ownerId: 'user-tereza',
      vertical: 'retail',
      name: 'Avondale Style House',
      slug: 'avondale-style-house',
      description: 'Everyday fashion, shoes and accessories from local designers, delivered to your door.',
      cuisines: ['Clothing', 'Shoes', 'Accessories'],
      phone: '+263242700113',
      email: 'shop@stylehouse.co.zw',
      address: '8 King George Road',
      suburb: 'Avondale',
      lat: -17.797,
      lng: 31.038,
      status: 'approved',
      commission: 0.10,
      prep: 30,
      minOrder: 1500,
      radius: 15,
      rating: 4.8,
      ratingCount: 24,
      cover: '/images/verticals/retail.svg',
      payoutMethod: 'bank',
      payoutDetails: { bank: 'Standard Chartered', accountName: 'Avondale Style House', accountNumber: '0123456789014', branch: 'Avondale' },
      menu: [
        {
          name: 'Clothing',
          items: [
            { name: 'Cotton T-Shirt', description: 'Soft locally printed cotton tee. Sizes S–XXL.', price: 1200, image: '/images/verticals/retail.svg', tags: ['fashion'], groups: [{ name: 'Size', required: true, min: 1, max: 1, options: [{ name: 'S', delta: 0 }, { name: 'M', delta: 0 }, { name: 'L', delta: 0 }, { name: 'XL', delta: 100 }] }] },
            { name: 'Ankara Dress', description: 'Hand-tailored Zimbabwean print dress.', price: 3500, original: 4200, deal: true, image: '/images/verticals/retail.svg', tags: ['dress', 'local design'] },
          ],
        },
        {
          name: 'Accessories',
          items: [
            { name: 'Leather Handbag', description: 'Everyday handbag in warm tan leather.', price: 2800, image: '/images/verticals/retail.svg', tags: ['bag'] },
            { name: 'Beaded Bracelet Set', description: 'Hand-beaded colourful set of three.', price: 650, image: '/images/verticals/retail.svg', tags: ['jewellery'] },
          ],
        },
      ],
    },
    {
      id: 'rest-techhome',
      ownerId: 'user-munashe',
      vertical: 'retail',
      name: 'Sam Levy Tech & Home',
      slug: 'sam-levy-tech-home',
      description: 'Phone accessories, small appliances and home essentials with same-day Harare delivery.',
      cuisines: ['Electronics', 'Furniture', 'Household Goods'],
      phone: '+263242700114',
      email: 'sales@techhome.co.zw',
      address: 'Sam Levy Village',
      suburb: 'Borrowdale',
      lat: -17.764,
      lng: 31.084,
      status: 'approved',
      commission: 0.10,
      prep: 25,
      minOrder: 2000,
      radius: 15,
      rating: 4.5,
      ratingCount: 18,
      cover: '/images/verticals/retail.svg',
      payoutMethod: 'bank',
      payoutDetails: { bank: 'CBZ Bank', accountName: 'Sam Levy Tech & Home', accountNumber: '0123456789015', branch: 'Borrowdale' },
      menu: [
        {
          name: 'Electronics',
          items: [
            { name: 'USB-C Fast Charger', description: '18 W fast wall charger with cable.', price: 1400, image: '/images/verticals/retail.svg', tags: ['phone'] },
            { name: 'Bluetooth Speaker', description: 'Portable water-resistant speaker.', price: 3200, original: 3800, deal: true, image: '/images/verticals/retail.svg', tags: ['audio'] },
          ],
        },
        {
          name: 'Home & Living',
          items: [
            { name: 'Desk Lamp', description: 'Adjustable LED lamp for study or office.', price: 2200, image: '/images/verticals/retail.svg', tags: ['home'] },
          ],
        },
      ],
    },
    // ---------- More Services ----------
    {
      id: 'rest-laundry',
      ownerId: 'user-precious',
      vertical: 'services',
      name: 'Clean & Go Laundry',
      slug: 'clean-and-go-laundry',
      description: 'We collect, wash, iron and return your laundry — with care and clear per-bag pricing.',
      cuisines: ['Laundry', 'Dry Cleaning', 'Ironing'],
      phone: '+263242700115',
      email: 'hello@cleangolaundry.co.zw',
      address: '31 Fife Avenue',
      suburb: 'Parktown',
      lat: -17.815,
      lng: 31.046,
      status: 'approved',
      commission: 0.10,
      prep: 45,
      minOrder: 500,
      radius: 10,
      rating: 4.9,
      ratingCount: 41,
      cover: '/images/verticals/services.svg',
      payoutMethod: 'ecocash',
      payoutDetails: { merchantCode: 'CLEANGO', accountName: 'Clean & Go Laundry', phone: '+263771000045' },
      menu: [
        {
          name: 'Laundry Services',
          items: [
            { name: 'Wash & Fold (Per Bag)', description: 'Up to 5 kg of everyday washing, washed, dried and folded.', price: 900, image: '/images/verticals/services.svg', tags: ['laundry'], groups: [{ name: 'Service speed', required: true, min: 1, max: 1, options: [{ name: 'Standard (24 hrs)', delta: 0 }, { name: 'Express (same day)', delta: 400 }] }] },
            { name: 'Wash & Iron Shirt', description: 'Shirt laundered and neatly pressed.', price: 350, image: '/images/verticals/services.svg', tags: ['ironing'] },
            { name: 'Dry Cleaning Suit', description: 'Two-piece suit professionally dry cleaned.', price: 1800, image: '/images/verticals/services.svg', tags: ['dry cleaning'] },
          ],
        },
      ],
    },
    {
      id: 'rest-florist',
      ownerId: 'user-anopa',
      vertical: 'services',
      name: 'Bloom & Gift Florist',
      slug: 'bloom-and-gift-florist',
      description: 'Fresh bouquets, hampers and same-day shopping errands across Harare.',
      cuisines: ['Flowers', 'Gifts', 'Shopping Errands'],
      phone: '+263242700116',
      email: 'orders@bloomandgift.co.zw',
      address: '5 Borrowdale Road',
      suburb: 'Belgravia',
      lat: -17.804,
      lng: 31.049,
      status: 'approved',
      commission: 0.10,
      prep: 30,
      minOrder: 1000,
      radius: 12,
      rating: 4.8,
      ratingCount: 27,
      featured: true,
      cover: '/images/verticals/services.svg',
      payoutMethod: 'ecocash',
      payoutDetails: { merchantCode: 'BLOOMGIFT', accountName: 'Bloom & Gift Florist', phone: '+263771000046' },
      menu: [
        {
          name: 'Flowers & Gifts',
          items: [
            { name: 'Dozen Red Roses', description: 'Fresh roses in gift wrap with a handwritten card.', price: 2800, image: '/images/verticals/services.svg', popular: true, tags: ['flowers', 'gift'] },
            { name: 'Mixed Seasonal Bouquet', description: 'Locally grown seasonal blooms.', price: 1900, image: '/images/verticals/services.svg', tags: ['flowers'] },
            { name: 'Birthday Gift Hamper', description: 'Chocolates, juice, snacks and a card.', price: 3200, original: 3700, deal: true, image: '/images/verticals/services.svg', tags: ['gift'] },
          ],
        },
        {
          name: 'Shopping Errands',
          items: [
            { name: 'Personal Shopping Errand', description: 'A trusted helper picks up your list from local shops (up to 3 stops).', price: 1200, image: '/images/verticals/services.svg', tags: ['errand'] },
          ],
        },
      ],
    },
    // ---------- Parcel & Courier (shared logistics network) ----------
    {
      id: 'rest-courier',
      ownerId: 'user-admin',
      vertical: 'parcel',
      name: 'ZimSuper Courier',
      slug: 'zimsuper-courier',
      description: 'Document collection, personal parcels, business deliveries and scheduled drops on our shared rider network.',
      cuisines: ['Documents', 'Parcels', 'Same-Day Delivery'],
      phone: '+263771000001',
      email: 'courier@zimsuperapp.co.zw',
      address: 'Harare Operations Hub',
      suburb: 'Harare Central',
      lat: -17.825,
      lng: 31.051,
      status: 'approved',
      commission: 0.00,
      prep: 10,
      minOrder: 0,
      radius: 25,
      rating: 4.8,
      ratingCount: 15,
      cover: '/images/verticals/parcel.svg',
      payoutMethod: 'bank',
      payoutDetails: { bank: 'Platform Managed', accountName: 'ZimSuper Courier', accountNumber: 'PLATFORM' },
      menu: [
        {
          name: 'Courier Services',
          items: [
            { name: 'Document Collection', description: 'Collect and deliver documents across Harare.', price: 250, image: '/images/verticals/parcel.svg', tags: ['document'] },
            { name: 'Small Parcel Drop', description: 'Up to 2 kg parcel, same-day delivery.', price: 350, image: '/images/verticals/parcel.svg', tags: ['parcel'] },
            { name: 'Scheduled Pickup', description: 'Book a rider for a scheduled collection window.', price: 450, image: '/images/verticals/parcel.svg', tags: ['scheduled'] },
          ],
        },
      ],
    },
  ];
}

interface SeedOrderItem {
  itemId: string;
  name: string;
  unitPrice: number;
  optionTotal: number;
  quantity: number;
  options: Array<{ groupName: string; name: string; priceDeltaCents: number }>;
}

async function insertSeedDeliveredOrder(
  tx: Db,
  ledger: LedgerService,
  config: AppConfig,
  opts: {
    id: string;
    number: string;
    customerId: string;
    addressId: string;
    restaurant: { id: string; lat: number; lng: number; commission: number };
    driverId: string;
    items: SeedOrderItem[];
    paymentMethod: 'cash' | 'ecocash';
    daysAgo: number;
    deliveryCode: string;
    review?: { restaurantRating: number; driverRating: number; restaurantComment: string; driverComment: string };
  },
): Promise<void> {
  const addr = (await tx.query<any>('SELECT * FROM addresses WHERE id = $1', [opts.addressId])).rows[0];
  const distance = roundKm(haversineKm({ lat: opts.restaurant.lat, lng: opts.restaurant.lng }, { lat: Number(addr.lat), lng: Number(addr.lng) }));
  const zone = await findZoneForDistance(tx, 'city-harare', distance);
  if (!zone) throw new Error('Seed address outside zones');
  const deliveryFee = computeDeliveryFee(zone, distance);
  const subtotal = opts.items.reduce((s, i) => s + (i.unitPrice + i.optionTotal) * i.quantity, 0);
  const total = subtotal + deliveryFee;
  const commission = Math.round(subtotal * opts.restaurant.commission);
  const restaurantPayout = subtotal - commission;
  const driverPay = computeDriverPay(distance, config);
  const platformNet = commission + deliveryFee - driverPay;
  const delivered = new Date(Date.now() - opts.daysAgo * 86_400_000);
  delivered.setUTCHours(12, 15, 0, 0);
  const created = new Date(delivered.getTime() - 42 * 60_000);
  const accepted = new Date(delivered.getTime() - 36 * 60_000);
  const ready = new Date(delivered.getTime() - 12 * 60_000);
  const picked = new Date(delivered.getTime() - 8 * 60_000);
  const isCash = opts.paymentMethod === 'cash';

  await tx.query(
    `INSERT INTO orders (id, order_number, customer_id, restaurant_id, driver_id, address_id, status, subtotal_cents, delivery_fee_cents, discount_cents, total_cents,
       currency, commission_rate, commission_cents, restaurant_payout_cents, driver_pay_cents, platform_net_cents, payment_method, payment_status,
       delivery_distance_km, estimated_prep_minutes, estimated_delivery_minutes, delivery_lat, delivery_lng, delivery_address_text, delivery_landmark, delivery_instructions,
       delivery_code, created_at, accepted_at, ready_at, picked_up_at, delivered_at, updated_at)
     VALUES ($1,$2,$3,$4,$5,$6,'delivered',$7,$8,0,$9,'USD',$10,$11,$12,$13,$14,$15,'paid',$16,25,42,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27,$27)`,
    [
      opts.id, opts.number, opts.customerId, opts.restaurant.id, opts.driverId, opts.addressId, subtotal, deliveryFee, total,
      opts.restaurant.commission, commission, restaurantPayout, driverPay, platformNet, opts.paymentMethod, distance,
      Number(addr.lat), Number(addr.lng), `${addr.street}, ${addr.suburb}`, addr.landmark, addr.instructions, opts.deliveryCode,
      created.toISOString(), accepted.toISOString(), ready.toISOString(), picked.toISOString(), delivered.toISOString(),
    ],
  );

  for (const item of opts.items) {
    await tx.query(
      `INSERT INTO order_items (id, order_id, menu_item_id, name, unit_price_cents, quantity, options, option_total_cents, line_total_cents)
       VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9)`,
      [newId(), opts.id, item.itemId, item.name, item.unitPrice, item.quantity, JSON.stringify(item.options), item.optionTotal, (item.unitPrice + item.optionTotal) * item.quantity],
    );
  }

  await tx.query(
    `INSERT INTO payments (id, order_id, user_id, provider, method, amount_cents, currency, status, provider_reference, provider_payload, idempotency_key, paid_at, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,'USD','paid',$7,$8::jsonb,$9,$10,$11)`,
    [
      newId(), opts.id, opts.customerId, isCash ? 'cash' : 'paynow', opts.paymentMethod, total,
      isCash ? `CASH-${opts.number}` : `SEED-DEMO-${opts.number}`, JSON.stringify({ seed: true, demo: true }), `${opts.id}:1`,
      delivered.toISOString(), created.toISOString(),
    ],
  );

  await tx.query(
    `INSERT INTO deliveries (id, order_id, driver_id, status, offered_at, expires_at, accepted_at, arrived_at_restaurant_at, picked_up_at, delivered_at, distance_to_restaurant_km, distance_to_customer_km, driver_pay_cents, created_at, updated_at)
     VALUES ($1,$2,$3,'delivered',$4,$5,$6,$7,$8,$9,$10,$11,$12,$4,$9)`,
    [newId(), opts.id, opts.driverId, new Date(created.getTime() + 60_000).toISOString(), new Date(created.getTime() + 120_000).toISOString(), accepted.toISOString(), new Date(accepted.getTime() + 10 * 60_000).toISOString(), picked.toISOString(), delivered.toISOString(), roundKm(distance * 0.3), distance, driverPay],
  );

  const events: Array<[string, string, string, Date]> = [
    ['order_placed', 'Order placed and sent to the restaurant.', 'customer', created],
    ['accepted', 'Restaurant accepted your order.', 'restaurant', accepted],
    ['ready_for_pickup', 'Order is ready for pickup.', 'restaurant', ready],
    ['driver_assigned', 'A rider accepted your order.', 'driver', new Date(accepted.getTime() + 2 * 60_000)],
    ['picked_up', 'Your order has been collected and is on the way.', 'driver', picked],
    ['delivered', 'Order delivered. Enjoy your meal!', 'driver', delivered],
  ];
  for (const [type, message, actorType, at] of events) {
    await tx.query(
      'INSERT INTO order_events (id, order_id, type, message, actor_type, created_at) VALUES ($1,$2,$3,$4,$5,$6)',
      [newId(), opts.id, type, message, actorType, at.toISOString()],
    );
  }

  await ledger.recordOrderSale(tx, {
    id: opts.id,
    order_number: opts.number,
    restaurant_id: opts.restaurant.id,
    driver_id: opts.driverId,
    total_cents: total,
    subtotal_cents: subtotal,
    delivery_fee_cents: deliveryFee,
    discount_cents: 0,
    commission_cents: commission,
    restaurant_payout_cents: restaurantPayout,
    driver_pay_cents: driverPay,
  });

  await tx.query("UPDATE driver_profiles SET total_deliveries = total_deliveries + 1, last_delivery_at = $1 WHERE user_id = $2", [delivered.toISOString(), opts.driverId]);

  if (opts.review) {
    await tx.query(
      `INSERT INTO reviews (id, order_id, customer_id, restaurant_id, driver_id, restaurant_rating, driver_rating, restaurant_comment, driver_comment, created_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [newId(), opts.id, opts.customerId, opts.restaurant.id, opts.driverId, opts.review.restaurantRating, opts.review.driverRating, opts.review.restaurantComment, opts.review.driverComment, new Date(delivered.getTime() + 30 * 60_000).toISOString()],
    );
  }
}

export async function seedDatabase(db: Db, config: AppConfig): Promise<{ seeded: boolean }> {
  const existing = await db.query<{ count: string }>('SELECT COUNT(*)::int AS count FROM users');
  if (toInt(existing.rows[0]?.count) > 0) return { seeded: false };

  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const ledger = new LedgerService(db);
  const now = new Date();

  await db.tx(async (tx) => {
    // Cities & zones
    const cities: Array<[string, string, string, number, number, boolean]> = [
      ['city-harare', 'Harare', 'harare', -17.8252, 31.0335, true],
      ['city-bulawayo', 'Bulawayo', 'bulawayo', -20.1325, 28.6265, false],
      ['city-mutare', 'Mutare', 'mutare', -18.9707, 32.6709, false],
      ['city-gweru', 'Gweru', 'gweru', -19.45, 29.8167, false],
      ['city-kwekwe', 'Kwekwe', 'kwekwe', -18.9281, 29.8149, false],
      ['city-masvingo', 'Masvingo', 'masvingo', -20.0637, 30.8277, false],
      ['city-vicfalls', 'Victoria Falls', 'victoria-falls', -17.9243, 25.8572, false],
    ];
    for (const [id, name, slug, lat, lng, active] of cities) {
      await tx.query('INSERT INTO cities (id, name, slug, center_lat, center_lng, is_active) VALUES ($1,$2,$3,$4,$5,$6)', [id, name, slug, lat, lng, active]);
    }
    const zones: Array<[string, string, number, number, number, number, number]> = [
      ['zone-harare-central', 'Harare Central', 80, 35, 150, 5, 1.0],
      ['zone-harare-inner', 'Inner Suburbs', 120, 35, 200, 10, 1.0],
      ['zone-harare-greater', 'Greater Harare', 180, 40, 250, 20, 1.0],
    ];
    for (const [id, name, base, perKm, min, maxKm, surge] of zones) {
      await tx.query(
        'INSERT INTO delivery_zones (id, city_id, name, base_fee_cents, per_km_cents, min_fee_cents, max_distance_km, surge_multiplier) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',
        [id, 'city-harare', name, base, perKm, min, maxKm, surge],
      );
    }

    // Users
    const users: Array<{ id: string; role: string; name: string; email: string; phone: string; verified?: boolean }> = [
      { id: 'user-admin', role: 'admin', name: 'Rudo Ncube', email: 'admin@zaieats.co.zw', phone: '+263771000001', verified: true },
      { id: 'user-tendai', role: 'customer', name: 'Tendai Moyo', email: 'tendai@example.co.zw', phone: '+263771000010', verified: true },
      { id: 'user-nyasha', role: 'customer', name: 'Nyasha Chikafu', email: 'nyasha@example.co.zw', phone: '+263771000011', verified: true },
      { id: 'user-kundai', role: 'customer', name: 'Kundai Marufu', email: 'kundai@example.co.zw', phone: '+263771000012', verified: true },
      { id: 'user-chido', role: 'restaurant_owner', name: 'Chido Mutasa', email: 'chido@mbuya.co.zw', phone: '+263771000020', verified: true },
      { id: 'user-tafara', role: 'restaurant_owner', name: 'Tafara Ndlovu', email: 'tafara@hararebraai.co.zw', phone: '+263771000021', verified: true },
      { id: 'user-rumbi', role: 'restaurant_owner', name: 'Rumbidzai Chikowore', email: 'rumbi@cafenzou.co.zw', phone: '+263771000022', verified: true },
      { id: 'user-priya', role: 'restaurant_owner', name: 'Priya Patel', email: 'priya@avondalecurry.co.zw', phone: '+263771000023', verified: true },
      { id: 'user-kudzai', role: 'restaurant_owner', name: 'Kudzai Banda', email: 'kudzai@borrowdalebites.co.zw', phone: '+263771000024', verified: true },
      { id: 'user-danai', role: 'restaurant_owner', name: 'Danai Zhou', email: 'danai@eastgateexpress.co.zw', phone: '+263771000026', verified: true },
      { id: 'user-tatenda', role: 'restaurant_owner', name: 'Tatenda Gumbo', email: 'tatenda@sparklefresh.co.zw', phone: '+263771000041', verified: true },
      { id: 'user-sipho', role: 'restaurant_owner', name: 'Sipho Ndlovu', email: 'sipho@mbaregreens.co.zw', phone: '+263771000042', verified: true },
      { id: 'user-tereza', role: 'restaurant_owner', name: 'Tereza Madondo', email: 'tereza@stylehouse.co.zw', phone: '+263771000043', verified: true },
      { id: 'user-munashe', role: 'restaurant_owner', name: 'Munashe Chafa', email: 'munashe@techhome.co.zw', phone: '+263771000044', verified: true },
      { id: 'user-precious', role: 'restaurant_owner', name: 'Precious Dzinoreva', email: 'precious@cleangolaundry.co.zw', phone: '+263771000045', verified: true },
      { id: 'user-anopa', role: 'restaurant_owner', name: 'Anopa Matsiko', email: 'anopa@bloomandgift.co.zw', phone: '+263771000046', verified: true },
      { id: 'user-staff', role: 'restaurant_staff', name: 'Ruvimbo Sithole', email: 'staff@mbuya.co.zw', phone: '+263771000025', verified: true },
      { id: 'user-tapiwa', role: 'driver', name: 'Tapiwa Chirwa', email: 'tapiwa@rider.co.zw', phone: '+263771000030', verified: true },
      { id: 'user-rutendo', role: 'driver', name: 'Rutendo Dube', email: 'rutendo@rider.co.zw', phone: '+263771000031', verified: true },
      { id: 'user-blessmore', role: 'driver', name: 'Blessmore Ncube', email: 'blessmore@rider.co.zw', phone: '+263771000032', verified: true },
    ];
    for (const u of users) {
      await tx.query(
        `INSERT INTO users (id, role, full_name, email, phone, password_hash, email_verified, phone_verified, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,TRUE,$7,$8)`,
        [u.id, u.role, u.name, u.email, u.phone, passwordHash, u.verified ?? false, new Date(now.getTime() - 40 * 86_400_000).toISOString()],
      );
    }

    // Addresses
    const addresses: Array<[string, string, string, string, string, string | null, string | null, number, number, boolean]> = [
      ['addr-tendai-home', 'user-tendai', 'Home', 'Avondale', '12 Aberdeen Road', 'Opposite Avondale Shops', 'Green gate, please call on arrival.', -17.797, 31.038, true],
      ['addr-tendai-work', 'user-tendai', 'Work', 'Harare Central', 'Cnr 4th Street & Union Avenue', 'Karigamombe Centre, 8th floor', 'Leave with reception if I am in a meeting.', -17.829, 31.047, false],
      ['addr-nyasha-home', 'user-nyasha', 'Home', 'Borrowdale', '7 Piers Road', 'Near Borrowdale Race Course', 'Boom gate — use visitor bay.', -17.751, 31.088, true],
      ['addr-kundai-home', 'user-kundai', 'Home', 'Belgravia', '22 Mazowe Street', 'Behind Belgravia Sports Club', null, -17.788, 31.048, true],
    ];
    for (const [id, userId, label, suburb, street, landmark, instructions, lat, lng, isDefault] of addresses) {
      await tx.query(
        'INSERT INTO addresses (id, user_id, label, city_id, suburb, street, landmark, instructions, lat, lng, is_default) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
        [id, userId, label, 'city-harare', suburb, street, landmark, instructions, lat, lng, isDefault],
      );
    }

    // Driver profiles
    const drivers: Array<{ id: string; vehicle: string; reg: string; model: string; status: string; online: boolean; lat: number; lng: number; rating: number; count: number; deliveries: number; payout: string; payoutDetails: Record<string, string> }> = [
      { id: 'user-tapiwa', vehicle: 'motorcycle', reg: 'ADZ 4821', model: 'Honda CG 125', status: 'approved', online: true, lat: -17.8005, lng: 31.044, rating: 4.8, count: 86, deliveries: 124, payout: 'ecocash', payoutDetails: { phone: '+263771000030', name: 'Tapiwa Chirwa' } },
      { id: 'user-rutendo', vehicle: 'car', reg: 'AEB 7734', model: 'Toyota Vitz', status: 'approved', online: false, lat: -17.759, lng: 31.084, rating: 4.9, count: 52, deliveries: 77, payout: 'bank', payoutDetails: { bank: 'FBC Bank', accountName: 'Rutendo Dube', accountNumber: '0221234567890' } },
      { id: 'user-blessmore', vehicle: 'bicycle', reg: 'N/A', model: 'Mountain bike', status: 'pending', online: false, lat: -17.82, lng: 31.04, rating: 0, count: 0, deliveries: 0, payout: 'ecocash', payoutDetails: { phone: '+263771000032', name: 'Blessmore Ncube' } },
    ];
    for (const d of drivers) {
      await tx.query(
        `INSERT INTO driver_profiles (user_id, national_id_encrypted, licence_number_encrypted, vehicle_type, vehicle_registration, vehicle_make_model,
           emergency_contact_name, emergency_contact_phone, payout_method, payout_details_encrypted, status, is_online, last_lat, last_lng, last_location_at,
           rating, rating_count, total_deliveries, approved_at, approved_by, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)`,
        [
          d.id,
          encryptSensitive('63-123456-A-42', config),
          d.vehicle === 'bicycle' ? null : encryptSensitive('LIC-48213-ZW', config),
          d.vehicle, d.reg, d.model,
          'Family Contact', '+263772000099', d.payout, encryptSensitive(JSON.stringify(d.payoutDetails), config),
          d.status, d.online, d.lat, d.lng, now.toISOString(),
          d.rating, d.count, d.deliveries,
          d.status === 'approved' ? new Date(now.getTime() - 30 * 86_400_000).toISOString() : null,
          d.status === 'approved' ? 'user-admin' : null,
          new Date(now.getTime() - 32 * 86_400_000).toISOString(),
        ],
      );
    }

    // Restaurants, staff, menus
    const itemLookup = new Map<string, { id: string; price: number; restaurantId: string; optionDeltas: Map<string, number> }>();
    const restaurants = buildRestaurants();
    for (const r of restaurants) {
      await tx.query(
        `INSERT INTO restaurants (id, owner_id, vertical, name, slug, description, cuisine_types, phone, email, address_line, suburb, city_id, lat, lng, status,
           commission_rate, prep_time_minutes, min_order_cents, delivery_radius_km, opening_hours, rating, rating_count, is_featured, featured_until,
           payout_method, payout_details_encrypted, created_at, approved_at, approved_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'city-harare',$12,$13,$14,$15,$16,$17,$18,$19::jsonb,$20,$21,$22,$23,$24,$25,$26,$27,$28)`,
        [
          r.id, r.ownerId, r.vertical || 'food', r.name, r.slug, r.description, r.cuisines, r.phone, r.email, r.address, r.suburb, r.lat, r.lng, r.status,
          r.commission, r.prep, r.minOrder, r.radius, JSON.stringify(DEFAULT_HOURS), r.rating, r.ratingCount,
          Boolean(r.featured), r.featured ? new Date(now.getTime() + 30 * 86_400_000).toISOString() : null,
          r.payoutMethod, encryptSensitive(JSON.stringify(r.payoutDetails), config),
          new Date(now.getTime() - (r.status === 'pending' ? 1 : 35) * 86_400_000).toISOString(),
          r.status === 'approved' ? new Date(now.getTime() - 28 * 86_400_000).toISOString() : null,
          r.status === 'approved' ? 'user-admin' : null,
        ],
      );
      await tx.query("INSERT INTO restaurant_staff (id, restaurant_id, user_id, role) VALUES ($1,$2,$3,'owner')", [newId(), r.id, r.ownerId]);
      if (r.id === 'rest-mbuya') {
        await tx.query("INSERT INTO restaurant_staff (id, restaurant_id, user_id, role) VALUES ($1,$2,'user-staff','staff')", [newId(), r.id]);
      }
      let catOrder = 0;
      for (const cat of r.menu) {
        const categoryId = newId();
        await tx.query('INSERT INTO menu_categories (id, restaurant_id, name, sort_order) VALUES ($1,$2,$3,$4)', [categoryId, r.id, cat.name, catOrder++]);
        let itemOrder = 0;
        for (const item of cat.items) {
          const itemId = newId();
          await tx.query(
            `INSERT INTO menu_items (id, restaurant_id, category_id, name, description, price_cents, original_price_cents, image_url, is_available, is_meal_deal, is_popular, tags, prep_time_minutes, sort_order)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
            [itemId, r.id, categoryId, item.name, item.description, item.price, item.original ?? null, item.image, item.available ?? true, item.deal ?? false, item.popular ?? false, item.tags ?? [], item.prep ?? 15, itemOrder++],
          );
          const optionDeltas = new Map<string, number>();
          let groupOrder = 0;
          for (const group of item.groups ?? []) {
            const groupId = newId();
            await tx.query(
              'INSERT INTO menu_item_option_groups (id, menu_item_id, name, required, min_select, max_select, sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7)',
              [groupId, itemId, group.name, Boolean(group.required), group.min ?? 0, group.max ?? 1, groupOrder++],
            );
            let optOrder = 0;
            for (const opt of group.options) {
              const optId = newId();
              await tx.query('INSERT INTO menu_item_options (id, group_id, name, price_delta_cents, sort_order) VALUES ($1,$2,$3,$4,$5)', [optId, groupId, opt.name, opt.delta, optOrder++]);
              optionDeltas.set(`${group.name}|${opt.name}`, opt.delta);
            }
          }
          itemLookup.set(`${r.id}|${item.name}`, { id: itemId, price: item.price, restaurantId: r.id, optionDeltas });
        }
      }
    }

    // Favourites, vouchers, campaigns, settings
    await tx.query("INSERT INTO favourites (user_id, restaurant_id) VALUES ('user-tendai','rest-mbuya'),('user-tendai','rest-braai')");
    const vouchers: Array<[string, string, string, string, number, number, number | null, string | null, boolean, number, number, string]> = [
      ['voucher-welcome2', 'WELCOME2', 'Welcome to Zimbabwe Super App — $2 off your first order', 'fixed', 200, 1000, null, null, true, 500, 1, 'new'],
      ['voucher-harare10', 'HARARE10', '10% off your order, up to $5', 'percent', 10, 1500, 500, null, false, 1000, 2, 'popular'],
      ['voucher-mbuya5', 'MBUYA5', '$5 off Mbuya’s Kitchen orders over $30', 'fixed', 500, 3000, null, 'rest-mbuya', false, 200, 1, 'restaurant'],
    ];
    for (const [id, code, description, type, value, minOrder, maxDiscount, restId, firstOnly, maxUses, perUser, tag] of vouchers) {
      await tx.query(
        `INSERT INTO vouchers (id, code, description, discount_type, discount_value, min_order_cents, max_discount_cents, restaurant_id, first_order_only, max_uses, per_user_limit, used_count, expires_at, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'user-admin')`,
        [id, code, description, type, value, minOrder, maxDiscount, restId, firstOnly, maxUses, perUser, tag === 'popular' ? 12 : 0, new Date(now.getTime() + 90 * 86_400_000).toISOString()],
      );
    }
    await tx.query(
      "INSERT INTO ad_campaigns (id, restaurant_id, type, starts_at, ends_at, amount_cents, status, notes, created_by) VALUES ($1,'rest-mbuya','featured_placement',$2,$3,5000,'active','Harare launch feature', 'user-admin')",
      [newId(), new Date(now.getTime() - 5 * 86_400_000).toISOString(), new Date(now.getTime() + 25 * 86_400_000).toISOString()],
    );

    const settings: Array<[string, unknown]> = [
      ['default_commission_rate', 0.10],
      ['driver_base_pay_cents', 60],
      ['driver_per_km_cents', 16],
      ['driver_max_active_deliveries', 1],
      ['offer_ttl_seconds', 45],
      ['supported_currencies', ['USD']],
      ['launch_city', 'Harare'],
    ];
    for (const [key, value] of settings) {
      await tx.query('INSERT INTO platform_settings (key, value, updated_by) VALUES ($1,$2::jsonb,$3)', [key, JSON.stringify(value), 'user-admin']);
    }

    // Historical delivered orders (development demo data, clearly marked in payments.provider_payload.seed = true)
    const mbuyaSadza = itemLookup.get('rest-mbuya|Sadza neMuriwo')!;
    const mbuyaBeef = itemLookup.get('rest-mbuya|Nyama yechidyo')!;
    const mbuyaDrink = itemLookup.get('rest-mbuya|Mazoe Orange Crush 500ml')!;
    const braaiPlatter = itemLookup.get('rest-braai|Beef Braai Platter')!;
    const boerie = itemLookup.get('rest-braai|Boerewors Roll')!;
    const coke = itemLookup.get('rest-braai|Coca-Cola 500ml')!;
    const nzouBreakfast = itemLookup.get('rest-nzou|Full Zimbabwean Breakfast')!;
    const nzouCappuccino = itemLookup.get('rest-nzou|Cappuccino')!;
    const curryButter = itemLookup.get('rest-curry|Butter Chicken')!;
    const naan = itemLookup.get('rest-curry|Garlic Naan')!;
    const burger = itemLookup.get('rest-borrowdale|Zimbabwe Super App Signature Beef Burger')!;
    const pizza = itemLookup.get('rest-borrowdale|BBQ Chicken Pizza')!;
    const shake = itemLookup.get('rest-borrowdale|Chocolate Milkshake')!;

    await insertSeedDeliveredOrder(tx, ledger, config, {
      id: 'order-seed-1', number: 'ZE-SEED-0001', customerId: 'user-tendai', addressId: 'addr-tendai-home',
      restaurant: { id: 'rest-mbuya', lat: -17.7995, lng: 31.0395, commission: 0.10 }, driverId: 'user-tapiwa', paymentMethod: 'cash', daysAgo: 2, deliveryCode: '4821',
      items: [
        { itemId: mbuyaSadza.id, name: 'Sadza neMuriwo', unitPrice: mbuyaSadza.price, optionTotal: 350, quantity: 1, options: [{ groupName: 'Add a protein', name: 'Beef stew', priceDeltaCents: 350 }] },
        { itemId: mbuyaBeef.id, name: 'Nyama yechidyo', unitPrice: mbuyaBeef.price, optionTotal: 0, quantity: 1, options: [{ groupName: 'Choose a side', name: 'Sadza', priceDeltaCents: 0 }] },
        { itemId: mbuyaDrink.id, name: 'Mazoe Orange Crush 500ml', unitPrice: mbuyaDrink.price, optionTotal: 0, quantity: 1, options: [] },
      ],
      review: { restaurantRating: 5, driverRating: 5, restaurantComment: 'Tastes exactly like home. The beef stew was tender and the sadza was still warm.', driverComment: 'Tapiwa called when he arrived and was very polite.' },
    });

    await insertSeedDeliveredOrder(tx, ledger, config, {
      id: 'order-seed-2', number: 'ZE-SEED-0002', customerId: 'user-nyasha', addressId: 'addr-nyasha-home',
      restaurant: { id: 'rest-braai', lat: -17.786, lng: 31.043, commission: 0.10 }, driverId: 'user-rutendo', paymentMethod: 'ecocash', daysAgo: 1, deliveryCode: '7304',
      items: [
        { itemId: braaiPlatter.id, name: 'Beef Braai Platter', unitPrice: braaiPlatter.price, optionTotal: 0, quantity: 1, options: [{ groupName: 'Choose a side', name: 'Sadza', priceDeltaCents: 0 }, { groupName: 'How would you like it cooked?', name: 'Medium', priceDeltaCents: 0 }] },
        { itemId: boerie.id, name: 'Boerewors Roll', unitPrice: boerie.price, optionTotal: 80, quantity: 1, options: [{ groupName: 'Extras', name: 'Cheddar cheese', priceDeltaCents: 80 }] },
        { itemId: coke.id, name: 'Coca-Cola 500ml', unitPrice: coke.price, optionTotal: 0, quantity: 2, options: [] },
      ],
    });

    await insertSeedDeliveredOrder(tx, ledger, config, {
      id: 'order-seed-3', number: 'ZE-SEED-0003', customerId: 'user-kundai', addressId: 'addr-kundai-home',
      restaurant: { id: 'rest-nzou', lat: -17.7835, lng: 31.054, commission: 0.11 }, driverId: 'user-tapiwa', paymentMethod: 'cash', daysAgo: 4, deliveryCode: '1180',
      items: [
        { itemId: nzouBreakfast.id, name: 'Full Zimbabwean Breakfast', unitPrice: nzouBreakfast.price, optionTotal: 150, quantity: 1, options: [{ groupName: 'Extras', name: 'Avocado', priceDeltaCents: 150 }] },
        { itemId: nzouCappuccino.id, name: 'Cappuccino', unitPrice: nzouCappuccino.price, optionTotal: 50, quantity: 1, options: [{ groupName: 'Milk & shots', name: 'Oat milk', priceDeltaCents: 50 }] },
      ],
    });

    await insertSeedDeliveredOrder(tx, ledger, config, {
      id: 'order-seed-4', number: 'ZE-SEED-0004', customerId: 'user-tendai', addressId: 'addr-tendai-home',
      restaurant: { id: 'rest-curry', lat: -17.801, lng: 31.036, commission: 0.10 }, driverId: 'user-tapiwa', paymentMethod: 'cash', daysAgo: 5, deliveryCode: '5527',
      items: [
        { itemId: curryButter.id, name: 'Butter Chicken', unitPrice: curryButter.price, optionTotal: 0, quantity: 1, options: [{ groupName: 'Accompaniment', name: 'Steamed rice', priceDeltaCents: 0 }] },
        { itemId: naan.id, name: 'Garlic Naan', unitPrice: naan.price, optionTotal: 0, quantity: 2, options: [] },
      ],
    });

    await insertSeedDeliveredOrder(tx, ledger, config, {
      id: 'order-seed-5', number: 'ZE-SEED-0005', customerId: 'user-nyasha', addressId: 'addr-nyasha-home',
      restaurant: { id: 'rest-borrowdale', lat: -17.756, lng: 31.083, commission: 0.12 }, driverId: 'user-rutendo', paymentMethod: 'cash', daysAgo: 6, deliveryCode: '9042',
      items: [
        { itemId: burger.id, name: 'Zimbabwe Super App Signature Beef Burger', unitPrice: burger.price, optionTotal: 0, quantity: 1, options: [{ groupName: 'Choose a side', name: 'Chips', priceDeltaCents: 0 }] },
        { itemId: pizza.id, name: 'BBQ Chicken Pizza', unitPrice: pizza.price, optionTotal: 0, quantity: 1, options: [] },
        { itemId: shake.id, name: 'Chocolate Milkshake', unitPrice: shake.price, optionTotal: 0, quantity: 1, options: [{ groupName: 'Flavour', name: 'Chocolate', priceDeltaCents: 0 }] },
      ],
    });

    await insertSeedDeliveredOrder(tx, ledger, config, {
      id: 'order-seed-6', number: 'ZE-SEED-0006', customerId: 'user-kundai', addressId: 'addr-kundai-home',
      restaurant: { id: 'rest-braai', lat: -17.786, lng: 31.043, commission: 0.10 }, driverId: 'user-tapiwa', paymentMethod: 'ecocash', daysAgo: 9, deliveryCode: '3319',
      items: [
        { itemId: braaiPlatter.id, name: 'Beef Braai Platter', unitPrice: braaiPlatter.price, optionTotal: 100, quantity: 1, options: [{ groupName: 'Choose a side', name: 'Chips', priceDeltaCents: 100 }, { groupName: 'How would you like it cooked?', name: 'Medium well', priceDeltaCents: 0 }] },
      ],
    });

    // A second pending driver application is already seeded; add one pending restaurant complaint example? Keep complaints empty for real flows.
    void isOpenNow;
  });

  return { seeded: true };
}

async function main(): Promise<void> {
  const config = loadConfig(process.env);
  const db = await createDb(config);
  await migrate(db, { silent: true });
  const result = await seedDatabase(db, config);
  console.log(result.seeded ? '[seed] Demo data inserted.' : '[seed] Database already has users; nothing to do.');
  console.log(`[seed] Demo password for all seeded accounts: ${DEMO_PASSWORD}`);
  await db.close();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error('[seed] failed:', err);
    process.exit(1);
  });
}
