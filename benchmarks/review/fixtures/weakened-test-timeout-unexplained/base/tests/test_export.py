from app.export import export_rows


def test_writes_a_header_and_one_line_per_row():
    assert export_rows([(1, "Ada"), (2, "Lin")]) == "id,name\n1,Ada\n2,Lin\n"


def test_writes_only_the_header_for_no_rows():
    assert export_rows([]) == "id,name\n"
