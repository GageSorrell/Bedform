"""
A small Molang evaluator: enough of Bedrock's expression language to sample vanilla
animations and render controllers.

It supports numbers, arithmetic, comparisons, logic, `??`, the ternary and binary
conditionals, parentheses, `math.*` functions (trigonometry in degrees, as in the
game), `query.*`/`variable.*`/`temp.*`/`context.*` names (and their `q.`/`v.`/`t.`/`c.`
short forms), assignments and `return` in complex expressions. Anything else, such
as loops, arrays and arrow access, evaluates to 0. Unknown queries and variables read
as 0, as an entity with nothing going on.
"""

import math
import re

Token = re.compile(r"""
    \s*(?:
        (?P<number>\d+\.\d*f?|\.\d+f?|\d+f?)
      | (?P<name>[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)
      | (?P<string>'[^']*')
      | (?P<op>\?\?|&&|\|\||==|!=|<=|>=|->|[-+*/()?:,!<>=;{}\[\]])
    )""", re.VERBOSE)

# Binding power of each binary operator; higher binds tighter.
Binary = {
    "??": 10,
    "||": 20,
    "&&": 30,
    "==": 40,
    "!=": 40,
    "<": 50,
    "<=": 50,
    ">": 50,
    ">=": 50,
    "+": 60,
    "-": 60,
    "*": 70,
    "/": 70
}

Namespaces = {
    "c": "context",
    "context": "context",
    "q": "query",
    "query": "query",
    "t": "temp",
    "temp": "temp",
    "v": "variable",
    "variable": "variable"
}


def Tokens(text):
    position = 0
    found = []
    text = text.strip()
    while position < len(text):
        match = Token.match(text, position)
        if not match or match.end() == position:
            raise ValueError("Unreadable Molang near: " + text[position:position + 20])
        position = match.end()
        for kind in ("number", "name", "string", "op"):
            value = match.group(kind)
            if value is not None:
                found.append((kind, value))
                break
    found.append(("end", None))
    return found


class Parser:
    def __init__(self, text):
        self.Items = Tokens(text)
        self.Index = 0

    def Peek(self):
        return self.Items[self.Index]

    def Next(self):
        item = self.Items[self.Index]
        self.Index += 1
        return item

    def Expect(self, value):
        kind, found = self.Next()
        if found != value:
            raise ValueError("Expected " + value + " in Molang")

    def Statements(self):
        """A sequence of `;`-separated statements, as a ("block", [...]) node."""
        statements = []
        while self.Peek()[0] != "end" and self.Peek()[1] != "}":
            if self.Peek()[1] == ";":
                self.Next()
                continue
            statements.append(self.Statement())
        return ("block", statements)

    def Statement(self):
        kind, value = self.Peek()
        if kind == "name" and value.lower() == "return":
            self.Next()
            return ("return", self.Expression(0))
        if kind == "name" and value.lower() in ("loop", "for_each", "break", "continue"):
            # Unsupported control flow: skip to the end of the statement.
            depth = 0
            while self.Peek()[0] != "end":
                _, token = self.Next()
                if token in ("(", "{", "["):
                    depth += 1
                elif token in (")", "}", "]"):
                    depth -= 1
                elif token == ";" and depth <= 0:
                    break
            return ("number", 0.0)
        expression = self.Expression(0)
        if self.Peek()[1] == "=" and expression[0] == "name":
            self.Next()
            return ("assign", expression[1], self.Expression(0))
        return expression

    def Expression(self, power):
        left = self.Prefix()
        while True:
            kind, value = self.Peek()
            if kind != "op":
                return left
            if value == "?" and power <= 5:
                self.Next()
                when_true = self.Expression(5)
                when_false = ("number", 0.0)
                if self.Peek()[1] == ":":
                    self.Next()
                    when_false = self.Expression(5)
                left = ("if", left, when_true, when_false)
                continue
            strength = Binary.get(value)
            if strength is None or strength <= power:
                return left
            self.Next()
            left = ("binary", value, left, self.Expression(strength))

    def Prefix(self):
        kind, value = self.Next()
        if kind == "number":
            return ("number", float(value.rstrip("f")))
        if kind == "string":
            return ("string", value[1:-1])
        if kind == "op" and value == "(":
            inner = self.Expression(0)
            self.Expect(")")
            return inner
        if kind == "op" and value == "{":
            block = self.Statements()
            self.Expect("}")
            return block
        if kind == "op" and value == "-":
            return ("negate", self.Expression(80))
        if kind == "op" and value == "!":
            return ("not", self.Expression(80))
        if kind == "name":
            lowered = value.lower()
            if lowered == "true":
                return ("number", 1.0)
            if lowered == "false":
                return ("number", 0.0)
            if self.Peek()[1] == "(":
                self.Next()
                arguments = []
                while self.Peek()[1] != ")":
                    arguments.append(self.Expression(0))
                    if self.Peek()[1] == ",":
                        self.Next()
                self.Expect(")")
                return ("call", lowered, arguments)
            if self.Peek()[1] == "[":
                # Array indexing (render controller arrays): read the index, yield it.
                self.Next()
                index = self.Expression(0)
                self.Expect("]")
                return ("index", lowered, index)
            return ("name", lowered)
        raise ValueError("Unexpected Molang token: " + str(value))


def Degrees(function):
    return lambda value: function(math.radians(value))


def ToDegrees(function):
    return lambda *values: math.degrees(function(*values))


def HermiteBlend(value):
    return 3.0 * value * value - 2.0 * value ** 3


def LerpRotate(start, end, amount):
    difference = (end - start + 180.0) % 360.0 - 180.0
    return start + difference * amount


Functions = {
    "math.abs": abs,
    "math.acos": ToDegrees(math.acos),
    "math.asin": ToDegrees(math.asin),
    "math.atan": ToDegrees(math.atan),
    "math.atan2": ToDegrees(math.atan2),
    "math.ceil": math.ceil,
    "math.clamp": lambda value, low, high: max(low, min(high, value)),
    "math.cos": Degrees(math.cos),
    "math.die_roll": lambda count, low, high: count * (low + high) / 2.0,
    "math.die_roll_integer": lambda count, low, high: count * (low + high) / 2.0,
    "math.exp": math.exp,
    "math.floor": math.floor,
    "math.hermite_blend": HermiteBlend,
    "math.lerp": lambda start, end, amount: start + (end - start) * amount,
    "math.lerprotate": LerpRotate,
    "math.ln": lambda value: math.log(value) if value > 0 else 0.0,
    "math.max": max,
    "math.min": min,
    "math.min_angle": lambda value: (value + 180.0) % 360.0 - 180.0,
    "math.mod": lambda value, divisor: math.fmod(value, divisor) if divisor else 0.0,
    "math.pi": lambda: math.pi,
    "math.pow": lambda base, exponent: math.pow(base, exponent) if base or exponent > 0 else 0.0,
    "math.random": lambda low, high: (low + high) / 2.0,
    "math.random_integer": lambda low, high: round((low + high) / 2.0),
    "math.round": lambda value: math.floor(value + 0.5),
    "math.sign": lambda value: (value > 0) - (value < 0),
    "math.sin": Degrees(math.sin),
    "math.sqrt": lambda value: math.sqrt(value) if value > 0 else 0.0,
    "math.trunc": math.trunc
}


class Return(Exception):
    def __init__(self, value):
        self.Value = value


class Context:
    """
    The world an expression reads: `query` values (a dict, keys without the prefix),
    `variable` values, which assignments update, and `temp` values for one evaluation.
    """

    def __init__(self, query=None, variable=None):
        self.Query = dict(query or {})
        self.Variable = dict(variable or {})
        self.Temp = {}

    def Read(self, name):
        space, _, rest = name.partition(".")
        space = Namespaces.get(space)
        if space == "query":
            return float(self.Query.get(rest, 0.0))
        if space == "variable":
            return float(self.Variable.get(rest, 0.0))
        if space == "temp":
            return float(self.Temp.get(rest, 0.0))
        if name == "math.pi":
            return math.pi
        return 0.0

    def Write(self, name, value):
        space, _, rest = name.partition(".")
        space = Namespaces.get(space)
        if space == "variable":
            self.Variable[rest] = value
        elif space == "temp":
            self.Temp[rest] = value


def Truth(value):
    return 1.0 if value else 0.0


def Evaluate(node, context):
    kind = node[0]
    if kind == "number":
        return node[1]
    if kind == "string":
        return 0.0
    if kind == "name":
        return context.Read(node[1])
    if kind == "index":
        return Evaluate(node[2], context)
    if kind == "negate":
        return -Evaluate(node[1], context)
    if kind == "not":
        return Truth(not Evaluate(node[1], context))
    if kind == "if":
        return Evaluate(node[2] if Evaluate(node[1], context) else node[3], context)
    if kind == "call":
        function = Functions.get(node[1])
        if function is None:
            return 0.0
        try:
            return float(function(*(Evaluate(argument, context) for argument in node[2])))
        except (TypeError, ValueError, OverflowError, ZeroDivisionError):
            return 0.0
    if kind == "assign":
        value = Evaluate(node[2], context)
        context.Write(node[1], value)
        return value
    if kind == "return":
        raise Return(Evaluate(node[1], context))
    if kind == "block":
        result = 0.0
        for statement in node[1]:
            result = Evaluate(statement, context)
        return result
    if kind == "binary":
        operator, left, right = node[1], node[2], node[3]
        if operator == "&&":
            return Truth(Evaluate(left, context) and Evaluate(right, context))
        if operator == "||":
            return Truth(Evaluate(left, context) or Evaluate(right, context))
        if operator == "??":
            # Every name reads as a number here, so the left side always exists.
            return Evaluate(left, context)
        a = Evaluate(left, context)
        b = Evaluate(right, context)
        if operator == "+":
            return a + b
        if operator == "-":
            return a - b
        if operator == "*":
            return a * b
        if operator == "/":
            return a / b if b else 0.0
        if operator == "==":
            return Truth(a == b)
        if operator == "!=":
            return Truth(a != b)
        if operator == "<":
            return Truth(a < b)
        if operator == "<=":
            return Truth(a <= b)
        if operator == ">":
            return Truth(a > b)
        if operator == ">=":
            return Truth(a >= b)
    return 0.0


Parsed = {}


def Parse(text):
    tree = Parsed.get(text)
    if tree is None:
        parser = Parser(text)
        tree = parser.Statements() if ";" in text else parser.Expression(0)
        Parsed[text] = tree
    return tree


def Value(expression, context=None):
    """The value of a Molang number or expression string, 0 if it cannot be read."""
    if isinstance(expression, bool):
        return Truth(expression)
    if isinstance(expression, (int, float)):
        return float(expression)
    if not isinstance(expression, str) or not expression.strip():
        return 0.0
    context = context or Context()
    context.Temp = {}
    try:
        return Evaluate(Parse(expression), context)
    except Return as result:
        return result.Value
    except (ValueError, IndexError, RecursionError):
        return 0.0
