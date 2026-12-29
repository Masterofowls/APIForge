export type CodeInfo = { code: number; name: string; en: string; ru: string };

const list = (rows: [number, string, string, string][]): CodeInfo[] =>
  rows.map(([code, name, en, ru]) => ({ code, name, en, ru }));

/** The registry of IANA: https://www.iana.org/assignments/http-status-codes */
export const HTTP_CODES = list([
  [
    100,
    'Continue',
    'The headers are accepted; send the body.',
    'Заголовки приняты, можно отправлять тело.',
  ],
  [
    101,
    'Switching Protocols',
    'The server changes the protocol, for example to WebSocket.',
    'Сервер переходит на другой протокол, например WebSocket.',
  ],
  [
    102,
    'Processing',
    'The server is still working on the request (WebDAV).',
    'Сервер ещё обрабатывает запрос (WebDAV).',
  ],
  [
    103,
    'Early Hints',
    'Headers for preloading come before the final response.',
    'Заголовки для предзагрузки приходят до основного ответа.',
  ],
  [200, 'OK', 'The request succeeded.', 'Запрос выполнен.'],
  [
    201,
    'Created',
    'The request succeeded and a new resource was created.',
    'Запрос выполнен, создан новый ресурс.',
  ],
  [
    202,
    'Accepted',
    'The request is accepted, but processing is not finished.',
    'Запрос принят, но обработка ещё не завершена.',
  ],
  [
    203,
    'Non-Authoritative Information',
    'The response was changed by a proxy on the way.',
    'Ответ изменён промежуточным прокси.',
  ],
  [
    204,
    'No Content',
    'The request succeeded; the response has no body.',
    'Запрос выполнен, тела в ответе нет.',
  ],
  [
    205,
    'Reset Content',
    'The request succeeded; the client should reset its form.',
    'Запрос выполнен, клиенту следует очистить форму.',
  ],
  [
    206,
    'Partial Content',
    'Only the requested range of the resource is returned.',
    'Возвращена только запрошенная часть ресурса.',
  ],
  [
    207,
    'Multi-Status',
    'The body holds separate statuses for several operations (WebDAV).',
    'В теле отдельные статусы для нескольких операций (WebDAV).',
  ],
  [
    208,
    'Already Reported',
    'The members were listed earlier in the same response (WebDAV).',
    'Эти элементы уже перечислены выше в том же ответе (WebDAV).',
  ],
  [
    226,
    'IM Used',
    'The response is a result of applying changes to the resource.',
    'Ответ получен применением изменений к ресурсу.',
  ],
  [
    300,
    'Multiple Choices',
    'There are several variants of the resource.',
    'Есть несколько вариантов ресурса.',
  ],
  [
    301,
    'Moved Permanently',
    'The resource has a new permanent address.',
    'Ресурс навсегда переехал на новый адрес.',
  ],
  [
    302,
    'Found',
    'The resource is temporarily at another address.',
    'Ресурс временно находится по другому адресу.',
  ],
  [
    303,
    'See Other',
    'Get the result from another address with GET.',
    'Результат нужно получить по другому адресу методом GET.',
  ],
  [304, 'Not Modified', 'The cached copy is still fresh.', 'Копия в кэше не устарела.'],
  [
    307,
    'Temporary Redirect',
    'Repeat the request at another address; the method stays.',
    'Повторите запрос по другому адресу тем же методом.',
  ],
  [
    308,
    'Permanent Redirect',
    'Always use the new address; the method stays.',
    'Постоянный новый адрес, метод сохраняется.',
  ],
  [
    400,
    'Bad Request',
    'The server cannot read the request: check the syntax and fields.',
    'Сервер не понял запрос: проверьте синтаксис и поля.',
  ],
  [
    401,
    'Unauthorized',
    'Authorization is missing or not valid.',
    'Нет авторизации или она недействительна.',
  ],
  [
    402,
    'Payment Required',
    'Reserved; some services use it for payment limits.',
    'Зарезервирован; некоторые сервисы так сообщают об оплате.',
  ],
  [
    403,
    'Forbidden',
    'The server knows who you are and refuses access.',
    'Сервер знает, кто вы, и запрещает доступ.',
  ],
  [404, 'Not Found', 'There is nothing at this address.', 'По этому адресу ничего нет.'],
  [
    405,
    'Method Not Allowed',
    'This address does not accept the method.',
    'Этот адрес не принимает такой метод.',
  ],
  [
    406,
    'Not Acceptable',
    'No variant matches the Accept headers.',
    'Нет варианта, подходящего под заголовки Accept.',
  ],
  [
    407,
    'Proxy Authentication Required',
    'The proxy asks for authorization.',
    'Прокси требует авторизацию.',
  ],
  [
    408,
    'Request Timeout',
    'The server stopped waiting for the request.',
    'Сервер не дождался запроса.',
  ],
  [
    409,
    'Conflict',
    'The request conflicts with the current state of the resource.',
    'Запрос противоречит текущему состоянию ресурса.',
  ],
  [410, 'Gone', 'The resource was removed for good.', 'Ресурс удалён окончательно.'],
  [
    411,
    'Length Required',
    'The Content-Length header is required.',
    'Нужен заголовок Content-Length.',
  ],
  [
    412,
    'Precondition Failed',
    'A condition in the headers, such as If-Match, is false.',
    'Не выполнено условие из заголовков, например If-Match.',
  ],
  [
    413,
    'Content Too Large',
    'The body is larger than the server accepts.',
    'Тело запроса больше, чем принимает сервер.',
  ],
  [414, 'URI Too Long', 'The address is too long.', 'Слишком длинный адрес.'],
  [
    415,
    'Unsupported Media Type',
    'The server does not accept this Content-Type.',
    'Сервер не принимает такой Content-Type.',
  ],
  [
    416,
    'Range Not Satisfiable',
    'The requested range is outside the resource.',
    'Запрошенный диапазон выходит за пределы ресурса.',
  ],
  [
    417,
    'Expectation Failed',
    'The server cannot meet the Expect header.',
    'Сервер не может выполнить заголовок Expect.',
  ],
  [
    418,
    "I'm a teapot",
    'A joke code from 1998; no standard meaning.',
    'Шуточный код 1998 года, стандартного смысла нет.',
  ],
  [
    421,
    'Misdirected Request',
    'The request came to a server that does not serve this host.',
    'Запрос попал на сервер, который не обслуживает этот хост.',
  ],
  [
    422,
    'Unprocessable Content',
    'The syntax is correct, but the values are not accepted.',
    'Синтаксис верный, но значения не приняты.',
  ],
  [423, 'Locked', 'The resource is locked (WebDAV).', 'Ресурс заблокирован (WebDAV).'],
  [
    424,
    'Failed Dependency',
    'An earlier operation failed, so this one did too (WebDAV).',
    'Не выполнена предыдущая операция, поэтому и эта (WebDAV).',
  ],
  [
    425,
    'Too Early',
    'The server will not process a request that may be replayed.',
    'Сервер не обрабатывает запрос, который могут повторить.',
  ],
  [
    426,
    'Upgrade Required',
    'Switch to another protocol to continue.',
    'Нужно перейти на другой протокол.',
  ],
  [
    428,
    'Precondition Required',
    'The request must be conditional, for example with If-Match.',
    'Запрос должен быть условным, например с If-Match.',
  ],
  [
    429,
    'Too Many Requests',
    'The rate limit is reached; see Retry-After.',
    'Превышен лимит запросов, смотрите Retry-After.',
  ],
  [
    431,
    'Request Header Fields Too Large',
    'The headers or cookies are too large.',
    'Слишком большие заголовки или cookie.',
  ],
  [
    451,
    'Unavailable For Legal Reasons',
    'Access is closed for legal reasons.',
    'Доступ закрыт по юридическим причинам.',
  ],
  [
    500,
    'Internal Server Error',
    'The server failed; look at its log.',
    'Ошибка на сервере, смотрите его журнал.',
  ],
  [
    501,
    'Not Implemented',
    'The server does not support the method.',
    'Сервер не поддерживает этот метод.',
  ],
  [
    502,
    'Bad Gateway',
    'A gateway got a bad response from the server behind it.',
    'Шлюз получил неверный ответ от сервера за ним.',
  ],
  [
    503,
    'Service Unavailable',
    'The server is overloaded or under maintenance.',
    'Сервер перегружен или на обслуживании.',
  ],
  [
    504,
    'Gateway Timeout',
    'A gateway did not wait long enough for the server behind it.',
    'Шлюз не дождался ответа сервера за ним.',
  ],
  [
    505,
    'HTTP Version Not Supported',
    'The HTTP version is not supported.',
    'Версия HTTP не поддерживается.',
  ],
  [
    506,
    'Variant Also Negotiates',
    'Content negotiation is set up wrong on the server.',
    'На сервере неверно настроен выбор варианта ответа.',
  ],
  [
    507,
    'Insufficient Storage',
    'The server has no room to finish the request (WebDAV).',
    'На сервере не хватает места (WebDAV).',
  ],
  [
    508,
    'Loop Detected',
    'The server found an endless loop (WebDAV).',
    'Сервер обнаружил бесконечный цикл (WebDAV).',
  ],
  [
    510,
    'Not Extended',
    'More extensions are required; the code is obsolete.',
    'Нужны дополнительные расширения; код устарел.',
  ],
  [
    511,
    'Network Authentication Required',
    'Sign in to the network first, for example on public Wi-Fi.',
    'Сначала войдите в сеть, например в общественном Wi-Fi.',
  ],
]);

export const GRPC_CODES = list([
  [0, 'OK', 'The call succeeded.', 'Вызов выполнен.'],
  [1, 'CANCELLED', 'The caller cancelled the call.', 'Вызов отменён клиентом.'],
  [2, 'UNKNOWN', 'An error without a more exact code.', 'Ошибка без более точного кода.'],
  [3, 'INVALID_ARGUMENT', 'The message has a wrong value.', 'В сообщении неверное значение.'],
  [4, 'DEADLINE_EXCEEDED', 'The time limit ended before a reply.', 'Время ожидания истекло.'],
  [5, 'NOT_FOUND', 'The requested entity does not exist.', 'Запрошенного объекта нет.'],
  [6, 'ALREADY_EXISTS', 'The entity to create is already there.', 'Создаваемый объект уже есть.'],
  [7, 'PERMISSION_DENIED', 'You have no right to do this.', 'Нет прав на это действие.'],
  [8, 'RESOURCE_EXHAUSTED', 'A quota or a limit is used up.', 'Исчерпана квота или лимит.'],
  [
    9,
    'FAILED_PRECONDITION',
    'The system is not in the state the call needs.',
    'Система не в том состоянии, которое нужно вызову.',
  ],
  [
    10,
    'ABORTED',
    'A conflict, for example of two transactions.',
    'Конфликт, например двух транзакций.',
  ],
  [11, 'OUT_OF_RANGE', 'A value is past the allowed range.', 'Значение за пределами диапазона.'],
  [12, 'UNIMPLEMENTED', 'The server has no such method.', 'На сервере нет такого метода.'],
  [13, 'INTERNAL', 'The server broke its own rules.', 'Внутренняя ошибка сервера.'],
  [
    14,
    'UNAVAILABLE',
    'The service cannot be reached; try again.',
    'Сервис недоступен, повторите позже.',
  ],
  [15, 'DATA_LOSS', 'Data is lost or damaged.', 'Данные потеряны или повреждены.'],
  [
    16,
    'UNAUTHENTICATED',
    'Authorization is missing or not valid.',
    'Нет авторизации или она недействительна.',
  ],
]);

const CLASSES: Record<number, [string, string]> = {
  1: ['Informational response.', 'Информационный ответ.'],
  2: ['Success.', 'Успешный ответ.'],
  3: ['Redirection.', 'Перенаправление.'],
  4: ['Client error.', 'Ошибка в запросе клиента.'],
  5: ['Server error.', 'Ошибка на стороне сервера.'],
};

/** "201 Created: …". A code outside the registry gets the meaning of its class. */
export function describeStatus(code: number, language: 'en' | 'ru', grpc = false): string {
  const found = (grpc ? GRPC_CODES : HTTP_CODES).find((item) => item.code === code);
  if (found) return `${code} ${found.name}: ${found[language]}`;
  const group = grpc ? undefined : CLASSES[Math.floor(code / 100)];
  return group ? `${code}: ${group[language === 'ru' ? 1 : 0]}` : String(code);
}
