# Cómo funciona Tego

_[English version](how-it-works.md)_

Esta guía es para quienes usan Tego. Explica qué hace con lo que cargás, qué no hace, y los comportamientos chicos que
pueden sorprenderte.

1. [Cuentas y depósitos](#1-cuentas-y-depósitos)
2. [Cobertura](#2-cobertura)
3. [Tu propia cobertura](#3-tu-propia-cobertura)
4. [Cuando una entidad quiebra](#4-cuando-una-entidad-quiebra)
5. [Deudas](#5-deudas)
6. [Avisos](#6-avisos)
7. [Glosario](#7-glosario)

**Antes de empezar**

- Tego muestra datos y hace las cuentas. No da consejos de inversión ni te dice a dónde mover tu dinero.
- Tego no se conecta con tu banco. Solo sabe lo que cargás.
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
ahorros, bonos, fondos o deudas.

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
  producto tiene pagos registrados, se renovó, pasó a otra entidad o es parte de una quiebra. Te dice qué deshacer
  primero.
- **Deshacer una renovación** deja el depósito anterior como estaba antes de renovarlo. Se hace desde el depósito nuevo,
  antes de registrarle pagos. Después podés corregir el anterior, renovarlo de nuevo o eliminarlo.
- Una cuenta solo se puede eliminar cuando no tiene productos.

**Descarga.** En **Tus datos** podés descargar tus cuentas y cotitulares, depósitos y bonos, saldos y deudas, pagos,
movimientos y tu propia cobertura. Solo el archivo de depósitos y bonos se puede volver a importar.

**Rendimiento.** Tego muestra XIRR y TWR, después de los impuestos que registraste y por separado para cada moneda. Solo
incluyen productos cargados con sus condiciones.

**Cuentas compartidas.** Agregá a cada cotitular, de tu hogar o de afuera. La cuenta se divide en partes iguales; todavía
no podés cargar otras proporciones. Tu patrimonio neto cuenta solo la parte de tu hogar. La página de la cuenta, el
calendario y el rendimiento muestran igual los montos **completos**. De alguien fuera de tu hogar, Tego guarda solo el
nombre.

**Tipos de cambio.** Para guaraníes, Tego trae todos los días las cotizaciones del Banco Central del Paraguay para el
dólar, el euro, el real y el peso argentino, salvo que quien administra tu instalación lo haya desactivado. Gana la fecha
más nueva. En una misma fecha gana la que cargaste vos, así que una oficial de un día posterior reemplaza a la tuya.
Después de una semana, Tego te avisa que la cotización está vieja. Si falta una, Tego te la pide en vez de adivinar. El patrimonio neto se muestra en una sola moneda, que se define para toda la instalación.

**Lo que todavía no hace**

- No podés agregar acciones, criptomonedas, inmuebles ni objetos de valor.
- Muestra las reglas de cancelación anticipada, pero no calcula cuánto te darían.
- La descarga no incluye las quiebras que marcaste ni los tipos de cambio que cargaste.

_Notas de diseño (en inglés): [valuación](adr/0009-valuation-model.md), [condiciones](adr/0019-fixed-rate-terms.md),
[pagos](adr/0020-expected-cashflow-sync.md), [condiciones habituales](adr/0021-product-term-defaults.md),
[tipos de cambio](adr/0022-official-exchange-rates.md), [rendimiento](adr/0023-returns.md),
[calendario y renovaciones](adr/0024-income-calendar-and-rollovers.md),
[importar y exportar](adr/0025-csv-export-and-import.md),
[emisor y correcciones](adr/0031-changing-products.md), [deshacer renovaciones](adr/0033-undoing-renewals.md)._

## 2. Cobertura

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
- **El efectivo en casa** aparece como «fuera de entidades». Ningún seguro lo alcanza.

Al final de la página de cobertura de la aplicación están cada regla, su fuente y si está confirmada.

_Notas de diseño (en inglés): [cobertura](adr/0027-coverage-and-resolution.md),
[reglas de los seguros](adr/0007-insurance-scheme-rule-schema.md),
[sin tope y garantía del Estado](adr/0017-unlimited-cap-and-state-guarantees.md)._

## 3. Tu propia cobertura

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

## 4. Cuando una entidad quiebra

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
- Las cuotas de fondos son tuyas, no de la entidad, así que mantienen su valor.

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

## 5. Deudas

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

## 6. Avisos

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
- Un bono en un banco con seguro no abre «dinero sin seguro». Lo vas a ver sin cobertura en Cobertura.
- Si tus deudas igualan lo que tenés, los avisos por porcentaje no aparecen.

**Lo que no hace.** Los avisos aparecen solo dentro de Tego: no manda correos ni mensajes. Tampoco te avisa si un pago
llegó solo en parte; eso lo ves en el calendario.

_Nota de diseño (en inglés): [cobertura, exposición y avisos](adr/0027-coverage-and-resolution.md)._

## 7. Glosario

| Término                      | Qué significa                                                                                       |
| ---------------------------- | --------------------------------------------------------------------------------------------------- |
| **Intereses devengados**     | Intereses que ya ganaste pero todavía no te pagaron                                                 |
| **Acreencia**                | Lo que te deben después de una quiebra, el seguro o en la liquidación                               |
| **Capitalización**           | Los intereses se suman al capital y generan más intereses                                           |
| **Cupón**                    | Cada pago de intereses que te hace una inversión                                                    |
| **Tope de cobertura**        | Lo máximo que paga el seguro                                                                        |
| **Base de cálculo**          | Cómo se cuentan los días para calcular intereses, como días reales sobre un año de 365              |
| **Compensación de deudas**   | Descontar de tus depósitos en una entidad lo que le debés                                           |
| **Cancelación anticipada**   | Retirar la plata antes del vencimiento                                                              |
| **Hogar**                    | Vos y las personas cuyo dinero seguís en conjunto                                                   |
| **Entidad**                  | Un banco, financiera, cooperativa, casa de bolsa u otro lugar donde está tu dinero                  |
| **Liquidación**              | Vender lo que tenía una entidad que quebró para pagar lo que debía                                  |
| **Patrimonio neto**          | Lo que tenés menos lo que debés, en una sola moneda                                                 |
| **Categoría de titularidad** | De quién es una cuenta en Estados Unidos, como individual o conjunta. Cada una tiene su propio tope |
| **Capital**                  | El dinero que pusiste, sin intereses                                                                |
| **Resolución**               | Cuando la autoridad cierra una entidad y empieza a devolver el dinero                               |
| **Mercado secundario**       | Comprarle un depósito a otra persona en vez de al banco                                             |
| **Bono subordinado**         | Un bono que está entre los primeros en absorber pérdidas si su emisor quiebra                       |
| **TWR**                      | El rendimiento de una inversión sin el efecto de cuándo pusiste o retiraste dinero                  |
| **XIRR**                     | Tu rendimiento anual real, según cuándo pusiste y cuándo cobraste cada monto                        |

En la aplicación, tocá un término subrayado o pasá el cursor por encima para ver qué significa.

_Notas de diseño (en inglés): [rendimiento](adr/0023-returns.md), [condiciones](adr/0019-fixed-rate-terms.md),
[registrar una quiebra](adr/0028-institution-failures.md)._
