export const planCategories = ["社会学", "哲学与社会理论", "人类学", "历史", "文学批评", "医学人文", "虚构文学", "其他"] as const;
export const planStatuses = ["想读", "在读", "暂搁", "已读"] as const;
export type PlanBook = { id: string; title: string; author: string; category: typeof planCategories[number]; status: typeof planStatuses[number]; reason: string; topic: string; priority: boolean; note: string };
const row = (id: string, title: string, author: string, category: PlanBook["category"], topic: string, reason: string, priority = false, status: PlanBook["status"] = "想读"): PlanBook => ({id,title,author,category,topic,reason,priority,status,note:""});
export const planSeed: PlanBook[] = [
 row("craft","匠人","理查德·桑内特","社会学","劳动与创造","理解把事情做好本身的愿望，以及长期实践如何塑造能力；和自由自觉的劳动、自我实现最契合。",true),
 row("bauman","工作、消费主义和新穷人","齐格蒙特·鲍曼","社会学","劳动与创造","从生产者到消费者社会，考察消费资格、贫困与社会排斥。",false,"暂搁"),
 row("bullshit","毫无意义的工作","大卫·格雷伯","人类学","劳动与创造","思考技术进步、工作意义与异化劳动之间的张力，也检验作者论证。"),
 row("marx","1844年经济学哲学手稿","卡尔·马克思","哲学与社会理论","劳动与创造","理解自由自觉的活动、人的本质力量的对象化与异化劳动。"),
 row("marcuse","单向度的人","赫伯特·马尔库塞","哲学与社会理论","消费与身份","理解虚假需要、消费机制与批判能力的削弱。",false,"暂搁"),
 row("fromm-have","占有还是存在","埃里希·弗洛姆","哲学与社会理论","消费与身份","讨论占有式与存在式生活，理解人如何确认自身价值。"),
 row("fromm-sane","健全的社会","埃里希·弗洛姆","哲学与社会理论","消费与身份","追问物质丰裕何以仍可能伴随异化和空虚。"),
 row("goffman","日常生活中的自我呈现","欧文·戈夫曼","社会学","消费与身份","从前台、后台与印象管理观察学校、医院和社交媒体。"),
 row("distinction","区分：审美判断的社会批判","皮埃尔·布迪厄","社会学","消费与身份","考察审美趣味、教育、阶级和文化资本如何交织。"),
 row("escape","逃避自由","埃里希·弗洛姆","哲学与社会理论","消费与身份","探讨自主性与孤独、焦虑、从众之间的关系。"),
 row("willis","学做工","保罗·威利斯","社会学","结构与个人","反抗学校的年轻人为什么仍可能继承父辈的劳动位置？",true),
 row("evicted","扫地出门","马修·德斯蒙德","社会学","结构与个人","以家庭的住房经历理解贫穷、驱逐与制度。"),
 row("mills","社会学的想象力","赖特·米尔斯","社会学","结构与个人","在个人困扰、公共议题和历史之间建立联系。"),
 row("xiang","把自己作为方法","项飙、吴琦","人类学","结构与个人","由自己的经验进入社会问题，重新理解附近与青年焦虑。",false,"暂搁"),
 row("kleinman","疾病的叙事","阿瑟·克莱曼（凯博文）","医学人文","医学与生活","连接医学生的专业训练和患者的生活世界，理解疾病体验。",true),
 row("jameson","政治无意识","弗雷德里克·詹明信","文学批评","历史与文学","用三重阐释视域理解文学的象征行为、社会话语与历史形式。"),
 row("galeano","拉丁美洲被切开的血管","爱德华多·加莱亚诺","历史","历史与文学","从殖民掠夺、资源外流与经济依附理解拉美文学的历史处境。"),
 row("chasteen","拉丁美洲史：屠龙与浴火","约翰·查尔斯·查斯廷","历史","历史与文学","作为相对宽广的历史导览，与加莱亚诺的鲜明视角互参。"),
];
export const planTopics = ["劳动与创造","消费与身份","结构与个人","医学与生活","历史与文学"];
export const planStorageKey = "reading-room:annual-plan:v1";
export function validPlanBook(value: unknown): value is PlanBook {
 if(!value || typeof value !== "object") return false;
 const b = value as PlanBook;
 return [b.id,b.title,b.author,b.reason,b.topic,b.note].every(x=>typeof x==="string") && !!b.id && !!b.title.trim() && planCategories.includes(b.category) && planStatuses.includes(b.status) && typeof b.priority==="boolean";
}
