import InfiniteMenu from "./components/InfiniteMenu";
import type { MenuItem } from "./components/menu/helpers/grid";

const items: MenuItem[] = [
	{ image: "alhmabra-dentro", title: "Alhambra (interior)", date: new Date("2026-04-03")  },
	{ image: "andorra", title: "Andorra", date: new Date("2026-04-23")  },
	{ image: "argentona", title: "Argentona", date: new Date("2026-08-12") },
	{ image: "barruera", title: "Barruera", date: new Date("2026-08-17")  },
	{ image: "boi", title: "Boí", date: new Date("2026-08-17")  },
	{ image: "broto", title: "Broto" , date: new Date("2026-08-21") },
	{ image: "burgos", title: "Burgos", date: new Date("2026-10-25")  },
	{ image: "denia", title: "Dénia", date: new Date("2026-03-30") },
	{ image: "gijon", title: "A Coruña" , date: new Date("2026-10-23") },
	{ image: "granada", title: "Granada", date: new Date("2026-04-04")  },
	{ image: "lleida", title: "Lleida", date: new Date("2026-02-12") },
	{ image: "londres", title: "Londres", date: new Date("2026-05-09")  },
	{ image: "mataro", title: "Mataró", date: new Date("2026-06-27")  },
	{ image: "mont-rebei", title: "Mont-rebei" , date: new Date("2026-10-11") },
	{ image: "montserrat", title: "Montserrat" , date: new Date("2026-11-01") },
	{ image: "murcia", title: "Múrcia", date: new Date("2026-04-02")  },
	{ image: "oviedo", title: "Oviedo" , date: new Date("2026-10-18") },
	{ image: "port-aventura", title: "PortAventura" , date: new Date("2026-09-20") },
	{ image: "salou", title: "Salou" , date: new Date("2026-09-20") },
	{ image: "sant-jordi-concert", title: "Concert de Sant Jordi", date: new Date("2026-11-28") },
	{ image: "santander", title: "Santander", date: new Date("2026-10-17")  },
	{ image: "santiago-compostela", title: "Santiago de Compostel·la", date: new Date("2026-10-22")  },
	{ image: "tarragona", title: "Tarragona", date: new Date("2026-04-18")  },
	{ image: "valencia", title: "València", date: new Date("2026-04-06") },
	{ image: "vielha", title: "Vielha" , date: new Date("2026-08-23") },
].map(({ image, ...item }) => ({
	...item,
	image: `/fotos/${image}.avif`,
	locale: "ca-ES",
}));
function App() {
	return (
		<InfiniteMenu items={items} />
	);
}

export default App;
