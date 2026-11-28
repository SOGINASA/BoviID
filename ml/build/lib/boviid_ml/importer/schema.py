"""Column contracts for the supplied workbook. Raw values remain separate."""

# source header: (English field, type, required value)
SHEETS = {
    "Реестр": {
        "Инв. №": ("inventory", "identifier", True), "ИНЖ": ("inzh", "tag", False),
        "Кличка": ("name", "text", False), "Пол": ("sex", "sex", True),
        "Порода": ("breed", "breed", True), "Дата рождения": ("birth_date", "date", True),
        "Мать": ("dam_raw", "text", False), "Отец": ("sire_raw", "text", False),
        "Происхождение": ("origin_raw", "text", True),
        "Номер страны происхождения": ("foreign_id", "text", False),
        "Дата поступления": ("arrival_date", "date", False),
        "Группа": ("group", "group", False), "Статус": ("status", "status", True),
        "Примечание": ("note", "text", False),
    },
    "Осеменения": {
        "Дата": ("event_date", "date", True), "Инв. №": ("inventory", "identifier", True),
        "Бык": ("bull_raw", "text", True), "Семя с заданным полом": ("sexed", "boolean", False),
        "Техник": ("technician", "text", False), "Как выявили готовность": ("heat_detection_raw", "text", False),
        "Дата УЗИ": ("check_date", "date", False), "Результат УЗИ": ("check_result", "pregnancy", False),
    },
    "Отёлы": {
        "Дата отёла": ("event_date", "date", True), "Инв. № коровы": ("inventory", "identifier", True),
        "№ лактации": ("lactation_no", "integer", True), "Ход отёла": ("ease_raw", "text", False),
        "Пол телёнка": ("calf_sex", "sex", False), "Вес телёнка, кг": ("calf_weight_kg", "number", False),
        "Инв. № телёнка": ("calf_inventory", "identifier", False), "Примечание": ("note", "text", False),
    },
    "Контрольные дойки": {
        "Animal ID": ("inventory", "identifier", True), "Test date": ("event_date", "date", True),
        "Milk (kg)": ("milk_kg", "number", True), "Fat (%)": ("fat_pct", "number", False),
        "Protein (%)": ("protein_pct", "number", False), "SCC (x1000/ml)": ("scc_k", "number", False),
        "DIM": ("days_in_milk", "integer", True),
    },
    "Ветжурнал": {
        "Дата": ("event_date", "date", True), "Животное": ("animal_raw", "text", True),
        "Диагноз": ("diagnosis_raw", "text", True), "Препарат": ("drug", "text", True),
        "Доза": ("dose", "text", False), "Способ введения": ("route_raw", "text", False),
        "Курс, дн.": ("course_days", "integer", True),
        "Ожидание по молоку, дн.": ("milk_withdrawal_days", "integer", True),
        "Ветврач": ("vet", "text", False),
    },
    "Ветмероприятия": {
        "Дата": ("event_date", "date", True), "ИНЖ": ("inzh", "tag", True),
        "Мероприятие": ("procedure_raw", "text", True), "Препарат / метод": ("product", "text", False),
        "Серия": ("batch_no", "text", False), "Результат": ("result_raw", "text", False),
    },
    "Перемещения": {
        "Дата": ("event_date", "date", True), "Инв. №": ("inventory", "identifier", True),
        "Откуда": ("from_group", "group", False), "Куда": ("to_group", "group", False),
        "Основание": ("reason", "text", False),
    },
    "Выбытие": {
        "Дата": ("event_date", "date", True), "ИНЖ": ("inzh", "tag", False),
        "Инв. №": ("inventory", "identifier", True), "Вид выбытия": ("kind_raw", "text", True),
        "Причина": ("reason", "text", False), "Живой вес, кг": ("live_weight_kg", "number", False),
        "Акт №": ("act_no", "text", False),
    },
    "Быки": {
        "Код": ("code", "text", True), "Кличка": ("name", "text", True),
        "Порода": ("breed", "breed", True), "Поставщик": ("supplier", "text", False),
        "Страна": ("country", "text", False),
    },
}

EVENT_SHEETS = set(SHEETS) - {"Реестр", "Быки"}
