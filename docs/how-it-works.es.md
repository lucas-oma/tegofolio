# Cómo funciona Tego

_[English version](how-it-works.md)_

Esta guía es para quienes usan Tego. Explica qué hace con lo que cargás, qué no hace, y los comportamientos chicos que
pueden sorprenderte.

1. [Cuentas y depósitos](#1-cuentas-y-depósitos)
2. [Inversiones y bienes](#2-inversiones-y-bienes)
3. [Patrimonio y rendimiento](#3-patrimonio-y-rendimiento)
4. [Planificación](#4-planificación)
5. [Cobertura](#5-cobertura)
6. [Tu propia cobertura](#6-tu-propia-cobertura)
7. [Cuando una entidad quiebra](#7-cuando-una-entidad-quiebra)
8. [Deudas](#8-deudas)
9. [Avisos](#9-avisos)
10. [Tus datos](#10-tus-datos)
11. [Glosario](#11-glosario)

**Antes de empezar**

- Tego muestra datos y hace las cuentas. No da consejos de inversión ni te dice a dónde mover tu dinero.
- Tego no se conecta con tu banco ni con tu casa de bolsa. Solo sabe lo que cargás o importás, más los tipos de cambio y,
  si están activados, los precios.
- Los montos de cobertura son estimaciones. Si una entidad quiebra, los finales los define la autoridad.
- **[sin confirmar]** marca una cifra o regla legal que una persona todavía no confirmó con una fuente oficial. La
  aplicación también las marca. _[Lista completa, en inglés](verification.md)._

**Probalo con datos de ejemplo.** En el inicio, mientras no tengas cuentas, o al final de **Tus datos**, podés abrir un
ejemplo de Paraguay o de Estados Unidos. Es un hogar aparte, con bancos y montos inventados, así que nunca se mezcla con
el tuyo. Podés cambiar lo que quieras, volver a tu hogar cuando quieras o eliminar el ejemplo. Podés tener uno a la vez:
para ver el del otro país, primero eliminá el que tenés. _Nota de diseño (en inglés): [datos de ejemplo](adr/0032-demo-data.md)._

**Calculá tu cobertura sin crear una cuenta.** La calculadora de cobertura está abierta para cualquiera, en `/calculator`
o desde la página para ingresar. Cargás lo que tenés en cada entidad y ves cuánto está cubierto, con las mismas reglas
que el resto de Tego. Lo que escribís no sale de tu dispositivo, así que no se guarda nada: si recargás la página,
empezás de nuevo. Quien administra una instalación privada puede apagarla. _Nota de diseño (en inglés):
[calculadora pública](adr/0034-public-coverage-calculator.md)._

## 1. Cuentas y depósitos

Una **cuenta** pertenece a una entidad, o a ninguna si es efectivo en casa. Adentro agregás **productos**: depósitos,
ahorros, bonos, acciones, fondos, criptomonedas o deudas. Una casa o un auto no van en una cuenta: mirá
[inmuebles y objetos de valor](#inmuebles-y-objetos-de-valor).

**Entidades.** Las de Paraguay ya están en la lista. Para Estados Unidos, elegí otra entidad y
el país, y buscá en la lista oficial de bancos con seguro.
_Nota de diseño (en inglés): [directorio de entidades](adr/0035-institution-directory.md)._ Las cooperativas de crédito y las casas de bolsa no están,
así que esas las escribís. Una entidad que agregás la ve
solo tu hogar, y Tego deduce su seguro según el **tipo y país** que elijas. Si ponés «banco» y es una cooperativa, la
cobertura va a estar mal. Por ahora los únicos países son Paraguay y Estados Unidos.

**Dos formas de cargar un depósito o bono**

|                               | Con condiciones               | Solo el saldo                       |
| ----------------------------- | ----------------------------- | ----------------------------------- |
| Qué cargás                    | Capital, tasa, fechas y pagos | Lo que tenés en una fecha           |
| Intereses                     | Se calculan todos los días    | Solo los que cargues                |
| Calendario de pagos           | Sí                            | No                                  |
| Pagos atrasados y rendimiento | Sí                            | No                                  |
| Cómo se mantiene al día       | Registrás cada cobro          | Cargás un saldo nuevo cuando cambia |

- Un saldo no crece solo, aunque cargues una tasa.
- Tego completa las condiciones habituales de algunos productos. Son un punto de partida **[sin confirmar]**: comparalas
  con tu certificado.

**Quién lo emitió.** Si tenés un depósito o bono en una casa de bolsa, indicá qué entidad lo emitió. Esa es la que te
debe el dinero, así que cuentan su seguro, su tope y su quiebra. Si lo dejás vacío, Tego usa la entidad de la cuenta.
Podés cambiarlo después, salvo mientras la entidad que lo emitió esté marcada en quiebra.

**Pagos**

- Un pago está **atrasado** desde el día siguiente a su fecha y **no cobrado** pasados más de 30 días. Si llegó una
  parte, es **parcial**.
- El impuesto retenido cuenta como parte del pago, pero baja tu rendimiento.
- Cuando registrás un cobro, sale del depósito pero **no se suma a otra cuenta**. Actualizá el saldo de la cuenta donde
  llegó; si no, a tu patrimonio neto le va a faltar ese monto.
- Un pago que nunca llegó sigue contando como dinero que te deben.
- Si deshacés un cobro, los dos movimientos quedan en el historial.

**Renovaciones.** Desde la fecha de vencimiento podés renovar un depósito. El nuevo empieza en la fecha de pago del
anterior, y el rendimiento sigue sin cortes. Si no reinvertís los intereses, quedan como un pago pendiente.

**Corregir o eliminar**

- Podés cambiarle el nombre a cualquier cuenta o producto.
- **Corregir las condiciones** es para errores al cargar. Los pagos pendientes se calculan de nuevo y los que registraste
  no cambian. Si uno de esos no coincide con las condiciones nuevas, Tego te pide deshacerlo, corregir y registrarlo de
  nuevo.
- La moneda y el tipo de producto no se pueden corregir. Eliminá el producto y agregalo de nuevo.
- **Eliminar un producto** hace que deje de contar en todas las fechas, y no se puede deshacer. Tego no lo permite si el
  producto tiene pagos o movimientos registrados, se renovó, pasó a otra entidad o es parte de una quiebra. Te dice qué deshacer
  primero.
- **Deshacer una renovación** deja el depósito anterior como estaba antes de renovarlo. Se hace desde el depósito nuevo,
  antes de registrarle pagos. Después podés corregir el anterior, renovarlo de nuevo o eliminarlo.
- Una cuenta solo se puede eliminar cuando no tiene productos.

**Rendimiento.** Tego muestra XIRR y TWR de los productos cargados con sus condiciones, después de los impuestos que
registraste. Van por separado para cada moneda, y también todo junto en la moneda de tu hogar, con lo que ganaste o
perdiste por el tipo de cambio.

**Cuentas compartidas.** Agregá a cada cotitular, de tu hogar o de afuera. La cuenta se divide en partes iguales; todavía
no podés cargar otras proporciones. Tu patrimonio neto cuenta solo la parte de tu hogar, igual que Ingresos y Rendimiento. Las páginas de la cuenta y de sus productos, el
calendario, y la XIRR y la TWR muestran igual los montos **completos**. De alguien fuera de tu hogar, Tego guarda solo el
nombre.

**Tipos de cambio.** Para guaraníes, Tego trae todos los días las cotizaciones del Banco Central del Paraguay para el
dólar, el euro, el real y el peso argentino, salvo que quien administra tu instalación lo haya desactivado. Gana la fecha
más nueva. En una misma fecha gana la que cargaste vos, así que una oficial de un día posterior reemplaza a la tuya.
Después de una semana, Tego te avisa que la cotización está vieja. Si falta una, Tego te la pide en vez de adivinar. El patrimonio neto se muestra en una sola moneda, que se define para toda la instalación. También podés cargar el tipo de cambio de una fecha
pasada, en **Evolución del patrimonio neto**.

**Lo que todavía no hace**

- Muestra las reglas de cancelación anticipada, pero no calcula cuánto te darían.
- Las cuentas de ahorro y otros productos con solo el saldo no se pueden cerrar. En su lugar, cargá un saldo de cero.

_Notas de diseño (en inglés): [valuación](adr/0009-valuation-model.md), [condiciones](adr/0019-fixed-rate-terms.md),
[pagos](adr/0020-expected-cashflow-sync.md), [condiciones habituales](adr/0021-product-term-defaults.md),
[tipos de cambio](adr/0022-official-exchange-rates.md), [rendimiento](adr/0023-returns.md),
[calendario y renovaciones](adr/0024-income-calendar-and-rollovers.md),
[emisor y correcciones](adr/0031-changing-products.md), [deshacer renovaciones](adr/0033-undoing-renewals.md)._

## 2. Inversiones y bienes

### Acciones, fondos y criptomonedas

Abrí la cuenta donde las tenés y elegí **En unidades**. Cargás cuántas tenés y desde cuándo. Lo que costaron y el precio
de hoy son opcionales, pero sin el precio Tego no sabe cuánto valen, y sin el costo no puede calcular la ganancia.

Hay dos formas de mantenerlas al día, y elegís una para cada inversión:

|                 | Solo cuántas tenés                     | Cada movimiento                                 |
| --------------- | -------------------------------------- | ----------------------------------------------- |
| Qué cargás      | La cantidad de unidades, cuando cambia | Compras, ventas, dividendos, comisiones, splits |
| Ganancia        | Solo si decís cuánto pagaste           | Sí, también la de lo que vendiste               |
| Pasar a la otra | Registrá un movimiento cuando quieras  | Primero deshacé todos los movimientos           |

- Una venta no puede superar lo que tenías en esa fecha. Los movimientos no pueden ser anteriores al día en que empieza la
  inversión.
- **Las comisiones** van aparte del total. Suben lo que costó una compra y bajan lo que te dejó una venta.
- **Un split** cambia cuántas unidades tenés, no lo que valen. Cargá cuántas unidades nuevas recibiste por cada una: 2 si
  cada acción pasó a ser 2.
- Cuando registrás un movimiento, podés indicar de qué producto salió el dinero o a cuál fue. Entonces cambia su saldo,
  salvo que ya tenga uno **posterior**. Si no lo indicás, no cambia ningún saldo.
- Para corregir un movimiento, deshacelo y registralo de nuevo. Los dos quedan en el historial. Tego no lo deshace si una
  venta posterior necesita esas unidades, o si ya se usó el dinero que trajo.

**Cómo se calcula la ganancia.** Tego usa el **costo promedio** de tus unidades, con comisiones. Ejemplo: comprás 10 a
US$ 100 y 10 a US$ 120, así que cada una te costó US$ 110 en promedio. Si vendés 5 a US$ 130, ganás US$ 100, y las 15 que
te quedan costaron US$ 1.650. Es información, no un cálculo de impuestos: tu país puede pedir otro método.

### Precios

- Podés escribir un precio para cualquier fecha. Tego usa el último que haya hasta cada día, y siempre muestra su fecha.
  Después de 30 días lo marca como viejo.
- Sin ningún precio, la inversión no tiene valor. Tego lo dice en vez de contarla como cero.
- **Los precios automáticos** están apagados, salvo que quien administra tu instalación los active. En ese caso podés
  buscar cada inversión, elegir su símbolo, y Tego busca una vez por día el precio de cierre del día anterior.
- Si escribís un precio para una fecha, el tuyo gana sobre el automático.
- El símbolo tiene que cotizar en la moneda de la inversión. Algunas bolsas cotizan en centésimos, como los peniques. Tego
  no acepta esos.
- Al servicio de precios le llega lo que buscás y los símbolos que elegís, nunca quién los tiene ni cuánto.
- El servicio limita los pedidos por día, así que con muchas inversiones algunos precios pueden tener unos días.
- Si el precio de una acción o un fondo sube al doble o más, o baja a la mitad o menos, de un día para otro, Tego te pregunta si hubo un split. Nunca lo registra solo.
- No hay precio automático para acciones y fondos paraguayos. Esos los escribís vos.

### Inmuebles y objetos de valor

Una casa, un auto o joyas van en **Inmuebles y objetos de valor**, en el inicio. Decís cuánto vale y desde cuándo, y lo
actualizás cuando quieras. Tego no estima su precio.

- Cargá el valor completo. Si lo compraste con un préstamo, agregá el préstamo como una [deuda](#8-deudas).
- Cuenta en tu patrimonio neto, pero no en la cobertura: ningún seguro de depósitos lo alcanza.
- Puede tener varios titulares, en partes iguales, como una cuenta.
- Si lo vendés, elegí **Lo vendí**. Deja de contar desde ese día, y lo que valía antes queda en el historial.
  **Eliminarlo** lo saca de todas las fechas.

_Notas de diseño (en inglés): [inversiones y bienes](adr/0037-investments-and-dashboard.md),
[precios automáticos](adr/0038-automatic-prices.md)._

## 3. Patrimonio y rendimiento

Debajo de tu patrimonio neto, el inicio tiene enlaces a estas cuatro páginas. Todas cuentan solo la parte de tu hogar.

### Ver cómo cambió

Lo que tenías a fin de cada mes, de uno o cinco años, con los valores y tipos de cambio de ese momento.

- Incluye el dinero que agregaste o sacaste, no solo lo que ganaste.
- Si falta el tipo de cambio de un mes, ese mes no tiene total. Podés cargarlo en la misma página.
- Los puntos vacíos son meses donde falta algo o el tipo de cambio tiene más de un mes. La lista de abajo dice qué.
- Si corregís algo del pasado, los meses anteriores también cambian.

### Ver cómo se divide

Lo que tenés, por tipo, moneda, país, entidad o seguro. Las deudas van aparte.

- **El país** es el de la entidad que te debe el dinero. Para una acción, un fondo, una casa o un objeto de valor, elegilo
  en su página. Si no, aparece como «Sin país».
- **El seguro** muestra cuánto está cubierto, cuánto no y cuánto no se puede saber.

### Ver ingresos

Los intereses y dividendos que recibiste, por mes y por año, y los intereses que esperás cobrar en los próximos 12 meses.

- Cada moneda va por separado, y ya tienen descontado el impuesto retenido.
- Los intereses de cuentas de ahorro no aparecen, porque ahí solo cargás el saldo.
- Tego no adivina dividendos futuros.

### Ver rendimiento

**Qué te hizo ganar más,** por producto, cuenta o tipo, en 12 meses, este año o desde el inicio. Incluye intereses,
dividendos, cambios de precio y el efecto del tipo de cambio. Lo que no se puede calcular aparece con su nombre y el
motivo.

**Comparaciones.** Tego toma el dinero que pusiste y retiraste, en las mismas fechas, y calcula cuánto tendrías si hubiera
crecido como la inflación, o como una de tus propias inversiones. La tasa anual aparece solo después de un año. Es lo que
pasó, no lo que va a pasar.

- La inflación sale de datos oficiales para el guaraní y el dólar. La página dice su fuente y su último mes. Si tienen más
  de tres meses, Tego no los usa.

**Cuánto suben y bajan.** Para las inversiones con precios, Tego muestra la volatilidad y la mayor caída. Hacen falta al
menos 60 precios en unos tres meses, sin huecos largos. El ratio de Sharpe necesita un año de precios y una tasa sin
riesgo, que escribís vos y no se guarda.

**Lo que no incluye:** inmuebles, objetos de valor y productos con solo el saldo.

_Nota de diseño (en inglés): [inversiones y panel](adr/0037-investments-and-dashboard.md)._

## 4. Planificación

Seis páginas que miran hacia adelante. El inicio tiene enlaces a la proyección, la jubilación y tus metas, y las demás se
abren desde ahí.

**En todas**

- Son estimaciones, no promesas ni consejos. **Vos decidís qué suponer,** y Tego nunca sugiere una tasa. A lo sumo, muestra
  la inflación oficial o la tasa promedio que pagan tus propios depósitos.
- El porcentaje o monto que dejes vacío cuenta como cero.
- Usan los tipos de cambio de hoy para todas las fechas y no descuentan impuestos.
- **«En dinero de hoy»** quiere decir sin el efecto de la suba de precios. Con 4% de inflación por año, con 148 dentro de
  diez años comprás lo mismo que hoy con 100.

### Ver tu proyección

Cuánto podrías tener dentro de 1 a 30 años, mes a mes, si guardás un monto por mes y tu dinero rinde lo que suponés.

- Los depósitos y bonos con condiciones pagan en sus fechas reales. Lo que cobrás pasa a rendir lo que supusiste. Tego no
  supone que los renovás.
- El rendimiento vale para todo lo demás: ahorros, efectivo, acciones, fondos y criptomonedas. Si tenés cosas distintas,
  poné un promedio.
- Los bienes cambian con su propio porcentaje, que puede ser negativo.
- Las deudas, y lo que te debe una entidad que quebró, quedan como están.
- Lo que escribís no sale de tu dispositivo ni se guarda.

### Si renovás tus depósitos

Cuánto tendrías si renovaras tus depósitos y bonos una y otra vez. Elegís la tasa, cuántos meses dura cada renovación, y si
reinvertís los intereses o los cobrás.

- Hasta su vencimiento, cada depósito sigue con la tasa que ya tiene.
- La tasa nueva es la misma para todas las renovaciones. Podés poner una distinta para cada moneda.
- Si dejás vacía la duración, cada renovación dura un año.
- Acá tampoco se guarda lo que escribís. Esta página se abre desde la proyección y desde el calendario de pagos.

### Metas

Algo para lo que ahorrás, como una casa: cuánto, para cuándo y qué cuentas suman.

- Elegís qué porcentaje de cada cuenta suma. Entre todas tus metas, una cuenta no puede pasar el 100%, así el mismo dinero
  nunca cuenta dos veces.
- Tego divide lo que falta por los meses que quedan. Si agregás un rendimiento anual, el monto por mes también cuenta lo que
  tu dinero ganaría.
- No se restan las deudas, y el dinero en una entidad que quebró no suma.
- Las metas se guardan. Eliminar una no cambia tus cuentas.

### Calcular tu jubilación

Cuánto dinero cubriría tus gastos sin trabajar, y cuándo podrías llegar.

Escribís cuánto gastarías por año en dinero de hoy, otros ingresos como una jubilación, y qué parte de tu dinero sacarías
por año. Por ejemplo, si gastarías 100 por año y sacarías el 5% de tu dinero, necesitás 2.000. Con una jubilación de 40 por
año, necesitás 1.200.

- Mira hasta 50 años hacia adelante.
- Los inmuebles y objetos de valor no cuentan, porque no los gastás. Las deudas se restan.
- **Llegar a ese monto no quiere decir que el dinero dure toda la vida.** Eso es lo que mira el simulador.
- Lo que escribís no sale de tu dispositivo ni se guarda.

### Simular años buenos y malos

El simulador prueba tu plan en 1.000 futuros posibles, cada uno con sus años buenos y malos, y dice en cuántos te alcanza el
dinero hasta el año que elijas.

- **Cuánto varía el rendimiento** es cuánto se aleja un año normal del promedio. Con un promedio de 8% que varía 12%, unos
  dos de cada tres años rinden entre −4% y 20%.
- El **caso malo** es el que solo 1 de cada 10 futuros no alcanza. El **caso bueno**, el que solo 1 de cada 10 supera.
- Los depósitos con condiciones pagan lo pactado. Solo el resto tiene años buenos y malos.
- Cada año es al azar por separado, así que no imita crisis largas. Los años reales pueden ser peores.
- Todavía no se puede cargar una jubilación que empieza después de que dejás de trabajar.
- El plan se guarda en tu hogar. El resultado no: Tego lo calcula cada vez, con el dinero que tenés ese día.

### Topes de aportes

Algunas cuentas para la jubilación tienen un máximo que podés poner por año. Marcás la cuenta, anotás lo que ponés, y ves
cuánto te queda o por cuánto te pasaste.

- Por ahora solo hay topes de Estados Unidos: cuentas IRA, y planes 401(k) y 403(b), para 2026 y 2027.
  **[sin confirmar]**
- Las cuentas que comparten un tope se suman juntas, como una IRA tradicional y una Roth. Cada persona tiene su propio tope.
- Algunos topes son más altos desde cierta edad. El año de nacimiento es opcional, y Tego lo usa solo para eso.
- Anotar un aporte no cambia el saldo de la cuenta.
- No cuenta lo que agrega tu empleador, y tu tope puede ser menor según tus ingresos. Tego no calcula eso.

_Nota de diseño (en inglés): [planificación](adr/0041-planning.md)._

## 5. Cobertura

La cobertura responde una pregunta: **si esta entidad quebrara hoy, ¿cuánto te pagaría el seguro de depósitos?** Tego la
calcula de nuevo cada vez que abrís la página, por persona y por entidad.

Cada monto termina en uno de tres grupos:

- **Cubierto:** lo paga el seguro.
- **Paga tus deudas:** se descuenta de lo que debés ahí. No lo recibís, pero tampoco lo perdés.
- **Sin cobertura:** Tego dice por qué, por ejemplo porque supera el tope o porque los bonos no se cubren.

**Lo que Tego no sabe, no lo adivina.** Si falta una cotización, un saldo o una categoría, el producto va a una lista
aparte con el motivo. No se cuenta como cubierto ni como sin cobertura.

**Reglas que tiene Tego**

| Seguro                             | Tope                                                                                                           | Cubre                                        |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| Paraguay: FGD                      | ₲228.300.000 por persona en cada entidad (75 × el salario mínimo de ₲3.044.000) **[sin confirmar]**            | Ahorro, cuenta corriente y depósitos a plazo |
| Paraguay: garantía del Estado, BNF | Sin tope **[sin confirmar]**                                                                                   | Lo mismo, en el Banco Nacional de Fomento    |
| Estados Unidos: FDIC               | US$ 250.000 por persona, banco y categoría de titularidad **[sin confirmar]**                                  | Ahorro, cuenta corriente y depósitos a plazo |
| Estados Unidos: SIPC               | US$ 500.000 por persona en cada casa de bolsa, de los cuales hasta US$ 250.000 en efectivo **[sin confirmar]** | Títulos y efectivo en una casa de bolsa      |

Ningún seguro tiene todas sus reglas confirmadas por una persona todavía, así que tomá todo lo de esta sección como **[sin confirmar]**. Tego no tiene registrado ningún seguro para cooperativas, así que las muestra sin cobertura.

**Comportamientos chicos**

- **Los intereses devengados** cuentan para el tope con el FGD y la FDIC **[sin confirmar]**.
- **Los dólares en un banco paraguayo** se convierten a guaraníes y comparten el mismo tope **[sin confirmar]**. En una
  quiebra real, la cotización es la de la fecha de resolución.
- **Las cuentas conjuntas** se dividen en partes iguales, y cada parte se suma a los otros depósitos de esa persona **[sin confirmar]**. La
  SIPC es distinta: toma la cuenta conjunta entera, con un solo tope **[sin confirmar]**.
- **En bancos de Estados Unidos, elegí la categoría de titularidad** de cada cuenta. Sin ella no se puede calcular la
  cobertura.
- **Usos especiales:** en Paraguay, las garantías de comercio exterior y los depósitos judiciales se cubren sin tope **[sin confirmar]**. Lo marcás en el depósito. También podés marcar que se lo compraste a otra persona, porque el pago podría tardar más.
- **Vínculos con la entidad:** en Paraguay, sus gerentes, directores y personas vinculadas no tienen cobertura **[sin confirmar]**. Lo marcás en la cuenta.
- **Las reglas tienen fechas.** Los datos de Paraguay empiezan el 1 de julio de 2025. Para fechas anteriores, Tego dice
  que no sabe.
- **Inversiones:** las acciones, los fondos y otros títulos en una casa de bolsa de Estados Unidos cuentan para el tope de la SIPC, a su último precio. La SIPC
  interviene si la casa de bolsa quiebra y faltan tus títulos. Ningún seguro cubre una baja del precio. En Paraguay no se cubren las acciones ni los fondos **[sin confirmar]**.
- **Una inversión sin precio** va a la lista de lo que no se puede calcular.
- **El efectivo en casa** aparece como «fuera de entidades». Ningún seguro lo alcanza.

Al final de la página de cobertura de la aplicación están cada regla, su fuente y si está confirmada.

_Notas de diseño (en inglés): [cobertura](adr/0027-coverage-and-resolution.md),
[reglas de los seguros](adr/0007-insurance-scheme-rule-schema.md),
[sin tope y garantía del Estado](adr/0017-unlimited-cap-and-state-guarantees.md)._

## 6. Tu propia cobertura

Quizás tenés una protección que Tego no conoce, como una póliza privada o una garantía. Podés cargarla en
**Cobertura → Definir tu propia cobertura**.

- Se aplica solo a **lo que el seguro oficial deja afuera**. Nunca cambia un monto oficial.
- Elegís el límite, el porcentaje, los productos, las fechas y dónde se aplica: entidades completas o algunas cuentas.
- El límite puede ser **por persona en cada entidad** o **por cuenta**. Por cuenta, todos los cotitulares comparten un
  solo límite.
- Si tenés más de una, se aplican en el orden en que las agregaste, cada una a lo que dejó la anterior.
- Si no cubre intereses, Tego supone que todos los intereses están en la parte sin cobertura. Así nunca muestra más
  cobertura de la que tenés.
- Si su límite está en otra moneda y falta la cotización, el dinero queda como no cubierto por ella, y Tego lo dice.

**Corregir, terminar o eliminar**

- **Corregir** es para errores. Cambia la cobertura en todas las fechas.
- **Terminar** fija el último día, que todavía cuenta. Si cambiaron las condiciones, terminala y agregá otra.
- **Eliminar** hace que deje de contar en todas las fechas, como si nunca hubiera existido.

**Lo que no hace**

- Tego no puede verificar si el garante pagaría. Si el garante es la misma entidad, te avisa que la protección podría
  perderse con ella.
- No cierra avisos, y no cuenta en tu patrimonio neto si una entidad quiebra.
- No cubre deudas, ni lo que ya te deben después de una quiebra.

_Nota de diseño (en inglés): [cobertura que define un hogar](adr/0030-user-defined-coverage.md)._

## 7. Cuando una entidad quiebra

### Probalo antes

**¿Y si quiebra?** muestra qué recuperarías de una entidad, cómo y hasta cuándo. Siempre es para hoy y no cambia tus
datos. Para el FGD usa un plazo de 15 días, que se puede extender otros 15 **[sin confirmar]**.

### Marcar la quiebra

Tego no se entera solo de una quiebra. Quien administra tu instalación puede registrar una oficial, o podés marcarla vos,
solo para tu hogar.

- Solo el estado **En resolución** cuenta como quiebra. «Intervenida» o «En liquidación» no frenan nada por sí solos, y
  marcar «En liquidación» después no termina la quiebra.
- Si no estás de acuerdo con una quiebra oficial, marcá la entidad como **Activa** en la misma fecha. Para tu hogar, gana
  lo que marcaste.
- Podés cargar la cotización que fijó la autoridad. Si no, Tego usa la última de esa fecha o anterior.

Desde la fecha de resolución:

- Los depósitos, el efectivo y los bonos dejan de sumar intereses, y los pagos posteriores quedan **en pausa**. No
  cuentan como atrasados.
- Un pago que vencía antes y nunca llegó te lo siguen debiendo.
- Tu patrimonio neto cuenta solo lo que pagaría el seguro y lo que paga tus deudas. El resto aparece como «por reclamar» y
  cuenta como cero. Si falta algún dato para calcularlo, sigue contando tu saldo completo, y Tego lo dice.
- Las acciones, los fondos y las criptomonedas son tuyos, no de la entidad, así que mantienen su valor.

No perdés nada por marcarla: si lo deshacés, todo vuelve a como estaba. Si ya habías confirmado los montos, deshacé también eso.

### Confirmar los montos

Tego propone cómo se reparte tu dinero: lo que te debe el seguro, lo que se descontó de tus deudas y lo que queda por
reclamar. Comparalo con lo que te informe la autoridad, corregilo y confirmá. **Tego nunca confirma solo.**

- Tus productos ahí se cierran, y cada persona de tu hogar queda con lo que le deben, por separado.
- A alguien fuera de tu hogar no le queda nada en Tego, porque su parte no es dinero tuyo.
- Podés deshacerlo, pero antes tenés que deshacer los pagos que registraste.
- Si te olvidaste de un producto, deshacé la confirmación, agregá el producto y confirmá de nuevo. Hasta entonces, Tego calcula ese producto con su propio tope completo, así que puede mostrar cobertura de más.

### Registrar pagos

- Un **pago del seguro** se descuenta de lo que te debe el seguro. Si es más, el resto sale de lo que queda por reclamar.
  No podés registrar más de lo que te deben en total.
- Un **recupero de la liquidación** se descuenta solo de lo que queda por reclamar.
- Si indicás en qué producto lo recibiste, su saldo sube. Si ese producto ya tiene un saldo **posterior**, Tego no lo
  toca, porque supone que el pago está incluido.
- Lo que queda por reclamar vale cero hasta que cargues **cuánto esperás recuperar**. Solo ese monto cuenta en tu
  patrimonio neto.

**Las etapas de pago son solo una guía.** Las autoridades pueden anunciar pagos por partes y cambiar las condiciones en el
camino. Podés anotar cada etapa y, una vez confirmados los montos, ver cuánto debería recibir cada persona. Podés registrar cualquier pago sin ella. Por ahora, cada hogar anota las suyas.

### Pasar depósitos a otra entidad

Si otra entidad se quedó con tu dinero, hay dos formas:

- **Antes de confirmar los montos,** pasás productos enteros. Mantienen sus condiciones, sus pagos y su rendimiento.
- **Después,** pasás lo que te deben, incluso por encima del tope. Puede ir a un producto que ya tenés, a una cuenta de
  ahorro nueva o a un depósito nuevo con las condiciones de uno que se cerró.

Comportamientos chicos:

- El dinero ahora cuenta para la cobertura de la **nueva entidad**, junto con lo que ya tenías ahí.
- La cuenta nueva tiene los mismos titulares, pero **no tiene categoría de titularidad**. Si está en un banco de Estados
  Unidos, elegila de nuevo. Hasta entonces no se puede calcular su cobertura.
- Tus deudas pasan solo si las elegís.
- Podés deshacer un traspaso hasta que registres algo en el producto nuevo o se cierre.

_Nota de diseño (en inglés): [registrar una quiebra](adr/0028-institution-failures.md)._

## 8. Deudas

Cargá lo que debés en la cuenta de la entidad a la que se lo debés: un préstamo, una tarjeta o un sobregiro. Poné el
**saldo pendiente**, no la cuota.

- Las deudas se restan de tu patrimonio neto. En una cuenta compartida, se resta solo la parte de tu hogar.
- Actualizá el saldo a medida que pagás. Tego no calcula cuotas ni intereses de las deudas.
- También podés cargar cuánto está **vencido**. Dejalo vacío si estás al día.

**Si la entidad quiebra,** algunos seguros descuentan lo que debés antes de aplicar el tope. Por ejemplo, con ₲300M en
depósitos y un préstamo de ₲50M en el mismo banco, ₲50M pagan el préstamo. De los otros ₲250M, el FGD cubre ₲228,3M y
₲21,7M quedan sin cobertura.

- **No está confirmado si el FGD descuenta todas tus deudas o solo las vencidas** **[sin confirmar]**. Tego descuenta todas.
  Si descontar solo las vencidas dejara más dinero sin cobertura, te muestra los dos resultados.
- Para la garantía del Estado en el BNF y para la FDIC, Tego no descuenta nada. Para la SIPC, descuenta todo **[sin confirmar]**.
- Solo se descuentan las deudas en **esa** entidad. Las de otras no cambian nada.
- Tus deudas no se borran. Seguís debiendo lo que no se descontó.
- Cuando confirmás los montos, primero se paga la deuda vencida.

_Notas de diseño (en inglés): [qué deudas se descuentan](adr/0029-debt-netting-rule.md),
[cobertura](adr/0027-coverage-and-resolution.md)._

## 9. Avisos

| Aviso                     | Cuándo se abre                                                                 |
| ------------------------- | ------------------------------------------------------------------------------ |
| Superás el tope           | Una persona tiene en una entidad más que el tope del seguro                    |
| Dinero sin seguro         | Está en una entidad que ningún seguro registrado en Tego cubre                 |
| Mucho en una sola entidad | Más del 50% de tu patrimonio neto depende de ella. Podés cambiar el porcentaje |
| Bonos subordinados        | Son más del 10% de tu patrimonio neto. Podés cambiar el porcentaje             |
| Cambio de estado          | La entidad ya no está activa: intervenida, en resolución, fusionada…           |
| Corrección                | Un estado oficial del que te avisamos era un error. Se muestra 30 días         |
| Un pago no llegó          | Pasaron más de 30 días desde su fecha                                          |

El 50% y el 10% son los valores iniciales de Tego. No son límites legales ni recomendaciones. Dejá un campo vacío para no
recibir ese aviso.

- Los avisos se revisan cuando abrís el inicio o Avisos, y una vez por día.
- Un aviso se cierra solo cuando desaparece su causa. Marcarlo como leído no lo cierra.
- Si falta una cotización o un saldo, los avisos afectados siguen abiertos, porque Tego no puede saber si se resolvieron.
- Tu propia cobertura no cierra un aviso. El aviso dice cuánto cubriría.
- Después de una quiebra, «superás el tope» deja de aparecer para esa entidad, porque ya no podés mover el dinero.
- Las inversiones que tenés en una casa de bolsa cuentan para «mucho en una sola entidad», en esa casa de bolsa.
- Un bono en un banco con seguro no abre «dinero sin seguro». Lo vas a ver sin cobertura en Cobertura.
- Si tus deudas igualan lo que tenés, los avisos por porcentaje no aparecen.

**Lo que no hace.** Los avisos aparecen solo dentro de Tego: no manda correos ni mensajes. Tampoco te avisa si un pago
llegó solo en parte; eso lo ves en el calendario.

_Nota de diseño (en inglés): [cobertura, exposición y avisos](adr/0027-coverage-and-resolution.md)._

## 10. Tus datos

Lo que cargás es tuyo. **Tus datos** tiene todo para llevártelo, traerlo o conectarlo con otra cosa.

### Descargar archivos

Hay seis archivos CSV, que se abren con cualquier planilla: depósitos y bonos con sus condiciones, saldos y deudas (con
las unidades de las inversiones y el valor de los bienes), pagos esperados, movimientos, cuentas y titulares, y tu propia
cobertura.

### Importar archivos

- **El archivo de depósitos de Tego** se puede completar e importar de nuevo.
- **El archivo CSV de tu banco o casa de bolsa** también sirve. Puede tener depósitos y bonos, las inversiones que tenés
  hoy, o compras, ventas y dividendos. Indicás qué es cada columna, Tego sugiere lo que reconoce, y revisás cada fila antes
  de importar.

Comportamientos chicos:

- Primero creá la cuenta. Para compras y ventas, la inversión ya tiene que estar en Tego.
- Lo que ya está se saltea, así que podés importar el mismo archivo dos veces.
- Si una fecha o un número se puede leer de dos formas, Tego te pregunta.
- Podés guardar qué es cada columna como una **plantilla** para la próxima vez. Tego nunca guarda el archivo.
- Hasta 500 filas por archivo. No lee archivos PDF ni Excel, ni extractos de cuentas de ahorro.

### Copia completa

Un archivo con todo lo de un hogar: cuentas, productos, historial, cobertura propia, las quiebras que marcaste, los precios
y tipos de cambio que escribiste, tus metas, tu plan de jubilación, tus aportes y la configuración. Sirve de respaldo o para pasarte a otra instalación de Tego.

- **Guardala en un lugar seguro.** Tiene nombres y montos, y no está cifrada. No incluye correos, contraseñas ni claves.
- No incluye los precios automáticos ni las cotizaciones oficiales. Cada instalación busca los suyos.
- Tampoco guarda qué avisos habías leído.
- Cargarla siempre crea un **hogar nuevo**. Nunca cambia los que tenés.
- Si el archivo está dañado o fue modificado, o la instalación no tiene un banco o país que usás, Tego lo dice y no carga
  nada.
- Las otras personas de tu hogar quedan como nombres, sin acceso.

### Tus hogares

Cada hogar tiene sus propias cuentas e historial. Podés tener hasta 5, además del ejemplo. Al ingresar se abre el último que
usaste.

- Por ahora, un segundo hogar solo se crea cargando una copia completa.
- **Eliminar un hogar** borra todo lo que tiene y no se puede deshacer. Solo puede hacerlo su dueño, con el nombre del
  hogar y su contraseña. Antes, Tego te ofrece una copia. No podés eliminar el único que tenés.

### Claves para otros programas

Una clave permite que una planilla o un programa tuyo use tus datos sin tu contraseña.

- Abre un solo hogar: el que tenés abierto cuando la creás.
- **Solo lee**, salvo que elijas otra cosa. Una clave que también escribe puede cargar saldos, precios y movimientos de
  inversiones. Ninguna clave puede borrar nada, crear otras claves ni descargar la copia completa.
- Se muestra una sola vez, cuando la creás. Quien la tenga puede usar tus datos, así que no la compartas.
- Vence en 30 días, 90 días o un año. Si la borrás, deja de funcionar enseguida.
- Podés tener hasta 10, y cada una puede hacer 120 pedidos por minuto.

_Notas de diseño (en inglés): [importar y exportar](adr/0025-csv-export-and-import.md),
[importar cualquier CSV](adr/0039-import-any-csv.md),
[claves, hogares y copia completa](adr/0040-api-keys-and-full-copy.md)._

## 11. Glosario

| Término                      | Qué significa                                                                                       |
| ---------------------------- | --------------------------------------------------------------------------------------------------- |
| **Intereses devengados**     | Intereses que ya ganaste pero todavía no te pagaron                                                 |
| **Acreencia**                | Lo que te deben después de una quiebra, el seguro o en la liquidación                               |
| **Capitalización**           | Los intereses se suman al capital y generan más intereses                                           |
| **Costo promedio**           | Lo que pagaste en promedio por cada unidad que todavía tenés, con comisiones                        |
| **Cupón**                    | Cada pago de intereses que te hace una inversión                                                    |
| **Tope de cobertura**        | Lo máximo que paga el seguro                                                                        |
| **Tope de aportes**          | Lo máximo que podés poner por año en algunas cuentas                                                |
| **Base de cálculo**          | Cómo se cuentan los días para calcular intereses, como días reales sobre un año de 365              |
| **Compensación de deudas**   | Descontar de tus depósitos en una entidad lo que le debés                                           |
| **Cancelación anticipada**   | Retirar la plata antes del vencimiento                                                              |
| **En dinero de hoy**         | Un monto del futuro, sin el efecto de la suba de precios                                            |
| **Ganancia sin vender**      | Lo que valen hoy tus unidades menos lo que te costaron                                              |
| **Ganancia de lo vendido**   | Lo que te dejó una venta menos lo que te costaron esas unidades                                     |
| **Hogar**                    | Vos y las personas cuyo dinero seguís en conjunto                                                   |
| **Inflación**                | Cuánto suben los precios. Si tu dinero crece menos, con él podés comprar menos que antes            |
| **Entidad**                  | Un banco, financiera, cooperativa, casa de bolsa u otro lugar donde está tu dinero                  |
| **Mayor caída**              | Lo máximo que bajó desde un punto alto hasta el más bajo que vino después                           |
| **Liquidación**              | Vender lo que tenía una entidad que quebró para pagar lo que debía                                  |
| **Patrimonio neto**          | Lo que tenés menos lo que debés, en una sola moneda                                                 |
| **Categoría de titularidad** | De quién es una cuenta en Estados Unidos, como individual o conjunta. Cada una tiene su propio tope |
| **Capital**                  | El dinero que pusiste, sin intereses                                                                |
| **Resolución**               | Cuando la autoridad cierra una entidad y empieza a devolver el dinero                               |
| **Mercado secundario**       | Comprarle un depósito a otra persona en vez de al banco                                             |
| **Ratio de Sharpe**          | Cuánto rindió algo por encima de una tasa sin riesgo, por cada punto de volatilidad                 |
| **Split**                    | Cada acción pasa a ser varias, o varias pasan a ser una. El valor total no cambia                   |
| **Bono subordinado**         | Un bono que está entre los primeros en absorber pérdidas si su emisor quiebra                       |
| **TWR**                      | El rendimiento de una inversión sin el efecto de cuándo pusiste o retiraste dinero                  |
| **Volatilidad**              | Cuánto se mueve un precio en un año típico, para arriba o para abajo                                |
| **XIRR**                     | Tu rendimiento anual real, según cuándo pusiste y cuándo cobraste cada monto                        |

En la aplicación, tocá un término subrayado o pasá el cursor por encima para ver qué significa.

_Notas de diseño (en inglés): [rendimiento](adr/0023-returns.md), [condiciones](adr/0019-fixed-rate-terms.md),
[registrar una quiebra](adr/0028-institution-failures.md)._
