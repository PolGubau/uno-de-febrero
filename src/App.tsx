import InfiniteMenu from "./components/InfiniteMenu";
import type { MenuItem } from "./components/menu/helpers/grid";

const items: MenuItem[] = [
	{ image: "alhmabra-dentro", title: "Alhambra (interior)", date: new Date("2026-04-03")  },
	{ image: "andorra", title: "Andorra", date: new Date("2026-04-23"), locale: "ca-AD" },
	{ image: "argentona", title: "Argentona", date: new Date("2026-08-12"), locale: "ca-ES" },
	{ image: "barruera", title: "Barruera", date: new Date("2026-08-17"), locale: "ca-ES" },
	{ image: "boi", title: "Boí", date: new Date("2026-08-17"), locale: "ca-ES" },
	{ image: "broto", title: "Broto" , date: new Date("2026-08-21") },
	{ image: "burgos", title: "Burgos", date: new Date("2026-10-25")  },
	{ image: "denia", title: "Dénia", date: new Date("2026-03-30"), locale: "ca-ES-valencia" },
	{ image: "gijon", title: "A Coruña", date: new Date("2026-10-23"), locale: "gl-ES" },
	{ image: "granada", title: "Granada", date: new Date("2026-04-04")  },
	{ image: "lleida", title: "Lleida", date: new Date("2026-02-12"), locale: "ca-ES" },
	{ image: "londres", title: "Londres", date: new Date("2026-05-09"), locale: "en-GB" },
	{ image: "mataro", title: "Mataró", date: new Date("2026-06-27"), locale: "ca-ES" },
	{ image: "mont-rebei", title: "Mont-rebei", date: new Date("2026-10-11"), locale: "ca-ES" },
	{ image: "montserrat", title: "Montserrat", date: new Date("2026-11-01"), locale: "ca-ES" },
	{ image: "murcia", title: "Murcia", date: new Date("2026-04-02") },
	{ image: "oviedo", title: "Oviedo", date: new Date("2026-10-18"), locale: "ast-ES" },
	{ image: "port-aventura", title: "PortAventura", date: new Date("2026-09-20"), locale: "ca-ES" },
	{ image: "salou", title: "Salou", date: new Date("2026-09-20"), locale: "ca-ES" },
	{ image: "sant-jordi-concert", title: "Concert de Sant Jordi", date: new Date("2026-11-28"), locale: "ca-ES" },
	{ image: "santander", title: "Santander", date: new Date("2026-10-17")  },
	{ image: "santiago-compostela", title: "Santiago de Compostela", date: new Date("2026-10-22"), locale: "gl-ES" },
	{ image: "tarragona", title: "Tarragona", date: new Date("2026-04-18"), locale: "ca-ES" },
	{ image: "valencia", title: "València", date: new Date("2026-04-06"), locale: "ca-ES-valencia" },
	{ image: "vielha", title: "Vielha", date: new Date("2026-08-23"), locale: "oc-ES" },
].map(({ image, ...item }) => ({
	...item,
	image: `/fotos/${image}.avif`,
}));
function App() {
	return (
		<InfiniteMenu items={items} />
	);
}

export default App;
